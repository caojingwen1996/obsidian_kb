"""Parse corpus input and store immutable source/normalized document pairs."""

import hashlib
import os
import re
import stat
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import yaml


ERRORS = {
    "INVALID_INDEX_REQUEST": (422, "索引请求参数无效"),
    "DOCUMENT_INACTIVE": (409, "目标语料已停用"),
    "INDEX_TASK_CONFLICT": (409, "已有任务正在构建或检查索引"),
    "INDEX_CONFIG_MISMATCH": (409, "索引配置已变化，请提交全量重建"),
    "INDEX_VERSION_CONFLICT": (409, "活动索引代际已变化"),
    "INDEX_PLAN_SUPERSEDED": (409, "构建范围已变化，请提交新计划"),
    "CHUNKING_ERROR": (500, "语料切分校验失败"),
    "EMBEDDING_NOT_CONFIGURED": (503, "向量服务未配置"),
    "EMBEDDING_INPUT_TOO_LONG": (422, "向量输入超出限制"),
    "EMBEDDING_AUTH_ERROR": (502, "向量服务认证或权限错误"),
    "EMBEDDING_RATE_LIMIT": (503, "向量服务限流"),
    "EMBEDDING_TIMEOUT": (504, "向量服务请求超时"),
    "EMBEDDING_RESPONSE_INVALID": (502, "向量服务响应校验失败"),
    "EMBEDDING_SERVICE_ERROR": (502, "向量服务调用失败"),
    "VECTOR_STORE_ERROR": (503, "本地向量存储不可用"),
    "INDEX_INTEGRITY_ERROR": (500, "索引完整性校验失败"),
    "INDEX_STORAGE_ERROR": (503, "索引存储不可用"),
    "CHUNK_NOT_FOUND": (404, "索引片段不存在或已撤回"),
    "TASK_NOT_FOUND": (404, "任务不存在"),
    "TASK_NOT_RETRYABLE": (409, "仅可重试失败或中断任务"),
    "TASK_INTERRUPTED": (409, "服务中断，可显式重试"),
    "INDEX_BUILD_FAILED": (500, "索引构建失败"),
    "UNSUPPORTED_FORMAT": (422, "仅支持 Markdown 和 TXT 文件"),
    "FILE_TOO_LARGE": (413, "语料文件超过大小限制"),
    "IMPORT_LIMIT_EXCEEDED": (422, "本批次文件数量超过限制"),
    "INVALID_ENCODING": (422, "文件须使用 UTF-8 编码"),
    "INVALID_METADATA": (422, "语料元数据无效"),
    "EMPTY_BODY": (422, "语料正文为空"),
    "AUTHOR_MISMATCH": (422, "作者与配置不符"),
    "DOCUMENT_NOT_FOUND": (404, "文档或指定版本不存在"),
    "DOCUMENT_CONFLICT": (409, "文档身份或证据元数据冲突"),
    "VERSION_CONFLICT": (409, "文档版本已变化"),
    "PATH_NOT_ALLOWED": (422, "路径不在允许范围内"),
    "STORAGE_ERROR": (500, "语料存储操作失败"),
    "CORPUS_INTEGRITY_ERROR": (500, "语料归档完整性校验失败"),
}


class CorpusError(Exception):
    def __init__(self, code: str, *, retryable: bool = False):
        self.code = code
        self.status, self.message = ERRORS[code]
        self.retryable = retryable
        super().__init__(self.message)


@dataclass(frozen=True)
class Parsed:
    raw: bytes
    body: str
    metadata: dict
    filename: str


class _HeaderLoader(yaml.SafeLoader):
    """Reject ambiguous mappings, aliases and implicit field coercion."""

    def construct_mapping(self, node, deep=False):
        seen = set()
        for key, _ in node.value:
            if key.tag != "tag:yaml.org,2002:str" or key.value in seen:
                raise CorpusError("INVALID_METADATA")
            seen.add(key.value)
        return super().construct_mapping(node, deep)

    def compose_node(self, parent, index):
        if self.check_event(yaml.AliasEvent):
            raise CorpusError("INVALID_METADATA")
        return super().compose_node(parent, index)


# Keep the lexical date and its original zone even when the YAML scalar is unquoted.
_HeaderLoader.add_constructor("tag:yaml.org,2002:timestamp", _HeaderLoader.construct_scalar)


def _split_header(text: str) -> tuple[dict, str]:
    first, _, rest = text.partition("\n")
    if first.rstrip(" \t") != "---":
        return {}, text
    delimiter = re.search(r"^---[ \t]*(?:\n|\Z)", rest, re.MULTILINE)
    if delimiter is None:
        raise CorpusError("INVALID_METADATA")
    try:
        header = yaml.load(rest[:delimiter.start()], Loader=_HeaderLoader)
    except (yaml.YAMLError, RecursionError, ValueError, KeyError, OverflowError) as exc:
        raise CorpusError("INVALID_METADATA") from exc
    if header is not None and not isinstance(header, dict):
        raise CorpusError("INVALID_METADATA")
    return header or {}, rest[delimiter.end():]


def url_key(url: str | None) -> str | None:
    if url is None:
        return None
    try:
        if not url or any(char.isspace() or ord(char) < 32 for char in url) or "\\" in url:
            raise ValueError
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise ValueError
        # Preserve even empty '?' and '#' delimiters. Normalize only the authority.
        authority_start = url.index("://") + 3
        tail = url[authority_start + len(parts.netloc):]
        userinfo, sep, hostport = parts.netloc.rpartition("@")
        match = re.fullmatch(r"(\[[^\]]+\]|[^:\[\]]+)(?::([0-9]+))?", hostport)
        if not match:
            raise ValueError
        host, port = match.groups()
        default = 443 if parts.scheme == "https" else 80
        suffix = f":{port}" if port and parts.port != default else ""
        # An IPv6 scoped address may contain a case-sensitive interface name.
        address, zone_separator, zone = host.partition("%") if host.startswith("[") else (host, "", "")
        return f"{parts.scheme}://{userinfo}{sep}{address.lower()}{zone_separator}{zone}{suffix}{tail}"
    except ValueError as exc:
        raise CorpusError("INVALID_METADATA") from exc


DOC_TYPES = {"article", "post", "comment", "reply", "conversation", "other"}
_FIELDS = {
    "document_id", "author", "doc_type", "type", "title", "source", "source_id",
    "source_url", "parent_document_id", "published_at", "collected_at",
}
_REQUIRED_IF_PRESENT = {"document_id", "author", "doc_type", "type", "title"}


def _validate_time(value: str) -> None:
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            date.fromisoformat(value)
        elif not re.match(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ]", value) or datetime.fromisoformat(value).tzinfo is None:
            raise ValueError
    except ValueError as exc:
        raise CorpusError("INVALID_METADATA") from exc


def parse_document(raw: bytes, filename: str, author: str, aliases: tuple[str, ...] = ()) -> Parsed:
    if Path(filename).suffix.lower() not in {".md", ".txt"}:
        raise CorpusError("UNSUPPORTED_FORMAT")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise CorpusError("INVALID_ENCODING") from exc
    if "\0" in text:
        raise CorpusError("INVALID_ENCODING")
    header, body = _split_header(text.replace("\r\n", "\n").replace("\r", "\n"))
    if not body.strip():
        raise CorpusError("EMPTY_BODY")
    metadata = {}
    if "expected_version" in header:
        expected = header["expected_version"]
        if type(expected) is not int or not 1 <= expected <= 2**63 - 1:
            raise CorpusError("INVALID_METADATA")
        metadata["expected_version"] = expected
    for field in header.keys() & _FIELDS:
        value = header[field]
        if isinstance(value, str):
            value = value.strip() or None
        elif value is not None:
            raise CorpusError("INVALID_METADATA")
        if value is None and field in _REQUIRED_IF_PRESENT:
            raise CorpusError("INVALID_METADATA")
        if value and ("\0" in value or re.search(r"[\ud800-\udfff]", value)):
            raise CorpusError("INVALID_METADATA")
        metadata[field] = value

    if "type" in metadata:
        legacy_type = metadata.pop("type")
        if metadata.setdefault("doc_type", legacy_type) != legacy_type:
            raise CorpusError("INVALID_METADATA")
    if "doc_type" in metadata and metadata["doc_type"] not in DOC_TYPES:
        raise CorpusError("INVALID_METADATA")
    if "author" in metadata:
        if metadata["author"] not in (author, *aliases):
            raise CorpusError("AUTHOR_MISMATCH")
        metadata["author"] = author
    for field in ("published_at", "collected_at"):
        if value := metadata.get(field):
            _validate_time(value)
    url_key(metadata.get("source_url"))
    return Parsed(raw, body, metadata, filename)


@contextmanager
def _open_directory(name, parent=None):
    fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    try:
        yield fd
    finally:
        os.close(fd)


def _write_bytes(directory: int, name: str, value: bytes) -> None:
    fd = os.open(name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600, dir_fd=directory)
    with os.fdopen(fd, "wb") as stream:
        stream.write(value)
        stream.flush()
        os.fsync(stream.fileno())


def _read_bytes(directory: int, name: str) -> bytes:
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, "rb") as stream:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise CorpusError("CORPUS_INTEGRITY_ERROR")
        return stream.read()


def _digest(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _decode_archive(directory: int, raw_name: str, raw_hash: str, content_hash: str, metadata: dict | None) -> str:
    if _digest(_read_bytes(directory, raw_name)) != raw_hash:
        raise CorpusError("CORPUS_INTEGRITY_ERROR")
    normalized = _read_bytes(directory, "document.md").decode("utf-8")
    if not normalized.startswith("---\n"):
        raise CorpusError("CORPUS_INTEGRITY_ERROR")
    header, body = _split_header(normalized)
    if _digest(body.encode("utf-8")) != content_hash:
        raise CorpusError("CORPUS_INTEGRITY_ERROR")
    if metadata and any(key not in header or value != header[key] for key, value in metadata.items()):
        raise CorpusError("CORPUS_INTEGRITY_ERROR")
    return body


def _valid_id(value: str) -> bool:
    return re.fullmatch(r"DOC-[A-Za-z0-9-]+", value) is not None


def write_archive(archive: Path, document_id: str, version: int, parsed: Parsed, metadata: dict) -> tuple[str, str]:
    if not _valid_id(document_id) or version < 1:
        raise CorpusError("PATH_NOT_ALLOWED")
    suffix = Path(parsed.filename).suffix.lower()
    if suffix not in {".md", ".txt"}:
        raise CorpusError("UNSUPPORTED_FORMAT")
    raw_name = "source" + suffix
    version_dir = f"v{version:04d}"
    # Double quotes preserve YAML line-break scalars (including U+0085) exactly.
    header = yaml.safe_dump(metadata, sort_keys=True, allow_unicode=True, default_style='"')
    normalized = ("---\n" + header + "---\n" + parsed.body).encode("utf-8")
    try:
        archive.mkdir(parents=True, exist_ok=True)
        with _open_directory(archive) as root:
            try:
                os.mkdir(document_id, 0o700, dir_fd=root)
                os.fsync(root)
            except FileExistsError:
                pass
            with _open_directory(document_id, root) as directory:
                try:
                    os.stat(version_dir, dir_fd=directory, follow_symlinks=False)
                except FileNotFoundError:
                    pass
                else:
                    raise CorpusError("CORPUS_INTEGRITY_ERROR")
                temporary = ".tmp-" + uuid4().hex
                os.mkdir(temporary, 0o700, dir_fd=directory)
                with _open_directory(temporary, directory) as staging:
                    try:
                        _write_bytes(staging, raw_name, parsed.raw)
                        _write_bytes(staging, "document.md", normalized)
                        _decode_archive(staging, raw_name, _digest(parsed.raw), _digest(parsed.body.encode()), metadata)
                        os.fsync(staging)
                        os.rename(temporary, version_dir, src_dir_fd=directory, dst_dir_fd=directory)
                    except BaseException:
                        for name in (raw_name, "document.md"):
                            try:
                                os.unlink(name, dir_fd=staging)
                            except FileNotFoundError:
                                pass
                        os.rmdir(temporary, dir_fd=directory)
                        raise
                os.fsync(directory)
    except OSError as exc:
        raise CorpusError("STORAGE_ERROR") from exc
    prefix = f"{document_id}/{version_dir}/"
    return prefix + raw_name, prefix + "document.md"


def read_archive(archive: Path, raw_path: str, file_path: str, raw_hash: str, content_hash: str,
                 metadata: dict | None = None) -> str:
    try:
        doc, version, raw_name = raw_path.split("/")
        if (not _valid_id(doc) or not re.fullmatch(r"v[0-9]{4,}", version)
                or raw_name not in {"source.md", "source.txt"} or file_path != f"{doc}/{version}/document.md"):
            raise ValueError
        with _open_directory(archive) as root, _open_directory(doc, root) as directory, _open_directory(version, directory) as stored:
            return _decode_archive(stored, raw_name, raw_hash, content_hash, metadata)
    except (ValueError, OSError, CorpusError) as exc:
        raise CorpusError("CORPUS_INTEGRITY_ERROR") from exc
