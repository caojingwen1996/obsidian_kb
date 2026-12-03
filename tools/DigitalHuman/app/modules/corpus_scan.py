"""Bounded, per-document import from the configured local inbox."""
import errno
import hashlib
import json
import os
import stat
from collections import defaultdict
from contextlib import contextmanager
from pathlib import Path, PureWindowsPath
from typing import TYPE_CHECKING

from app.modules.corpus_text import CorpusError, parse_document

if TYPE_CHECKING:
    from app.repositories.corpus import CorpusRepository, ImportPreview

_DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


@contextmanager
def _directory(root_fd: int, relative: Path):
    # Open each component without following links, even if it changes after discovery.
    fd = os.dup(root_fd)
    try:
        for name in relative.parts:
            child = os.open(name, _DIRECTORY, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def _discover(root_fd: int, start: Path, recursive: bool, limit: int, extensions: frozenset[str]) -> list[Path]:
    pending = [start]
    paths = []
    while pending:
        directory = pending.pop()
        with _directory(root_fd, directory) as fd, os.scandir(fd) as entries:
            for entry in entries:
                path = directory / entry.name
                if entry.is_dir(follow_symlinks=False):
                    if recursive:
                        pending.append(path)
                elif path.suffix.lower() in extensions:
                    paths.append(path)
                    if len(paths) > limit:
                        raise CorpusError("IMPORT_LIMIT_EXCEEDED")
    return sorted(paths, key=Path.as_posix)


def _read(root_fd: int, path: Path, max_bytes: int) -> bytes:
    # O_NONBLOCK prevents a FIFO substituted for a regular file from blocking open().
    with _directory(root_fd, path.parent) as parent:
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        fd = os.open(path.name, flags, dir_fd=parent)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode):
                raise CorpusError("PATH_NOT_ALLOWED")
            if info.st_size > max_bytes:
                raise CorpusError("FILE_TOO_LARGE")
            with os.fdopen(fd, "rb", closefd=False) as handle:
                raw = handle.read(max_bytes + 1)
            if len(raw) > max_bytes:
                raise CorpusError("FILE_TOO_LARGE")
            return raw
        finally:
            os.close(fd)


def _identity_keys(preview: "ImportPreview") -> list[tuple]:
    keys = []
    if preview.document_id:
        keys.append(("document", preview.document_id))
    scope = (preview.source, preview.doc_type)
    if preview.source_id:
        keys.append(("source_id", *scope, preview.source_id))
    if preview.source_url_key:
        keys.append(("source_url", *scope, preview.source_url_key))
    return keys


def _file_error(exc: OSError) -> CorpusError:
    if exc.errno in (errno.ELOOP, errno.ENOTDIR, errno.ENOENT, errno.ENAMETOOLONG):
        return CorpusError("PATH_NOT_ALLOWED")
    return CorpusError("STORAGE_ERROR")


def _failure(path: Path, exc: CorpusError) -> dict:
    return {"file_name": path.as_posix(), "result": "conflict" if exc.status == 409 else "failed",
            "error": {"code": exc.code, "message": exc.message, "retryable": exc.retryable}}


def _scan(repo: "CorpusRepository", root: int, paths: list[Path], max_bytes: int,
          author: str, aliases: tuple[str, ...]) -> dict:
    items = {}
    raw_hashes = {}
    drafts = {}
    groups = defaultdict(list)
    for path in paths:
        try:
            raw = _read(root, path, max_bytes)
            parsed = parse_document(raw, path.name, author, aliases)
            preview = repo.preview_import(parsed)
            for key in _identity_keys(preview):
                # An identity field can itself approach the per-file byte limit.
                signature = hashlib.sha256(json.dumps(key).encode()).digest()
                groups[signature].append(path)
            raw_hashes[path] = hashlib.sha256(raw).digest()
            drafts[path] = preview.version_hash
        except CorpusError as exc:
            items[path] = _failure(path, exc)
        except OSError as exc:
            items[path] = _failure(path, _file_error(exc))

    # A file may bridge two groups, e.g. a source ID and a URL formerly imported alone.
    # Connected files must agree before any draft in that component can be committed.
    neighbors = defaultdict(set)
    for members in groups.values():
        first = members[0]
        neighbors[first].update(members)
        for path in members:
            neighbors[path].add(first)
    remaining = set(neighbors)
    while remaining:
        component = set()
        pending = [remaining.pop()]
        while pending:
            path = pending.pop()
            component.add(path)
            adjacent = remaining.intersection(neighbors[path])
            remaining.difference_update(adjacent)
            pending.extend(adjacent)
        if len({drafts[path] for path in component}) > 1:
            for path in component:
                items[path] = _failure(path, CorpusError("DOCUMENT_CONFLICT"))

    # Reopen one validated file at a time; retaining all decoded bodies could take gigabytes.
    for path in paths:
        if path in items:
            continue
        try:
            raw = _read(root, path, max_bytes)
            if hashlib.sha256(raw).digest() != raw_hashes[path]:
                raise CorpusError("DOCUMENT_CONFLICT")
            parsed = parse_document(raw, path.name, author, aliases)
            result = repo.import_document(parsed, expected_version=parsed.metadata.get("expected_version"))
            items[path] = {**result, "file_name": path.as_posix()}
        except CorpusError as exc:
            items[path] = _failure(path, exc)
        except OSError as exc:
            items[path] = _failure(path, _file_error(exc))
    summary = dict.fromkeys(("created", "updated", "duplicate", "conflict", "failed"), 0)
    for item in items.values():
        summary[item["result"]] += 1
    return {"summary": {**summary, "total": len(paths)}, "items": [items[path] for path in paths]}


def scan_documents(repo: "CorpusRepository", inbox: Path, relative_path: str, recursive: bool,
                   max_files: int, max_bytes: int, author: str, aliases: tuple[str, ...],
                   extensions: frozenset[str] = frozenset({".md", ".txt"})) -> dict:
    path = Path(relative_path)
    if (not relative_path or "\x00" in relative_path or path.is_absolute() or ".." in path.parts
            or PureWindowsPath(relative_path).anchor or "\\" in relative_path):
        raise CorpusError("PATH_NOT_ALLOWED")
    try:
        root = os.open(inbox, _DIRECTORY)
        try:
            paths = _discover(root, path, recursive, max_files, extensions)
            return _scan(repo, root, paths, max_bytes, author, aliases)
        finally:
            os.close(root)
    except OSError as exc:
        raise _file_error(exc) from exc
