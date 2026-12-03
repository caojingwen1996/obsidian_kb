import hashlib
import json
import os
import re
import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from threading import RLock
from uuid import uuid4

from app.modules.corpus_text import CorpusError, Parsed, read_archive, url_key, write_archive
from app.repositories.sqlite import SQLiteStore

# Source fields must come from the requested version, even after identity enrichment.
_SELECT = """SELECT v.*, d.persona_id, d.doc_type, d.latest_version, d.is_active,
    v.source_snapshot AS source, v.source_id_snapshot AS source_id
    FROM documents d JOIN document_versions v USING(document_id)"""
_LATEST = " AND v.version=d.latest_version"
_EVIDENCE = ("author", "title", "published_at", "source", "source_id", "source_url",
             "doc_type", "parent_document_id", "normalizer_version", "content_hash")
_ARCHIVED = (*_EVIDENCE, "persona_id", "document_id", "version", "title_origin", "published_date",
             "collected_at", "collected_at_origin", "version_hash", "raw_hash", "body_length")
_OPTIONAL = ("source", "source_id", "source_url", "published_at", "parent_document_id")


def _now():
    return datetime.now(UTC).isoformat()


def _digest(data: bytes):
    return hashlib.sha256(data).hexdigest()


def _public(row: sqlite3.Row):
    data = dict(row)
    for field in ("raw_file_path", "file_path", "source_snapshot", "source_id_snapshot"):
        data.pop(field)
    data["is_active"] = bool(row["is_active"])
    return data


def _archive_metadata(record):
    return {key: record[key] for key in _ARCHIVED}


@contextmanager
def _directory(name, parent=None):
    fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    try:
        yield fd
    finally:
        os.close(fd)


@dataclass(frozen=True)
class ImportPreview:
    document_id: str | None
    source: str | None
    doc_type: str
    source_id: str | None
    source_url_key: str | None
    version_hash: str


class CorpusRepository:
    def __init__(self, sqlite: SQLiteStore, archive: Path, persona_id: str, author: str):
        self.sqlite = sqlite
        self.archive = archive
        self.persona_id = persona_id
        self.author = author
        self._lock = RLock()

    @contextmanager
    def _transaction(self, *, write=False):
        try:
            with self.sqlite.transaction(write=write) as db:
                db.row_factory = sqlite3.Row
                yield db
        except CorpusError:
            raise
        except (OSError, sqlite3.Error, RuntimeError) as exc:
            raise CorpusError("STORAGE_ERROR") from exc

    def initialize(self):
        ddl = Path(__file__).with_name("corpus_schema.sql").read_text(encoding="utf-8")
        with self._lock, self._transaction(write=True) as db:
            self.archive.mkdir(parents=True, exist_ok=True)
            if self.archive.is_symlink():
                raise CorpusError("PATH_NOT_ALLOWED")
            for statement in ddl.split(";"):
                if statement.strip():
                    db.execute(statement)

    def _find(self, db, document_id, version=None):
        clause = _LATEST if version is None else " AND v.version=?"
        params = [self.persona_id, document_id]
        if version is not None:
            params.append(version)
        row = db.execute(_SELECT + " WHERE d.persona_id=? AND d.document_id=?" + clause, params).fetchone()
        if row is None:
            raise CorpusError("DOCUMENT_NOT_FOUND")
        return row

    def _match(self, db, parsed, content_hash):
        meta = parsed.metadata
        explicit = meta.get("document_id")
        target = self._find(db, explicit) if explicit else None
        scope = (self.persona_id, meta.get("source", target["source"] if target else None),
                 meta.get("doc_type", target["doc_type"] if target else "other"))
        source_id = meta.get("source_id", target["source_id"] if target else None)
        source_url = meta.get("source_url", target["source_url"] if target else None)
        if source_id and not scope[1]:
            raise CorpusError("INVALID_METADATA")
        ids = {explicit} if explicit else set()
        for col, value in (("source_id", source_id), ("source_url_key", url_key(source_url) if source_url else None)):
            if value:
                row = db.execute(f"""SELECT document_id FROM documents WHERE persona_id=?
                                 AND source IS ? AND doc_type=? AND {col}=?""", (*scope, value)).fetchone()
                if row:
                    ids.add(row[0])
        if len(ids) > 1:
            raise CorpusError("DOCUMENT_CONFLICT")
        if ids:
            current = target if explicit else self._find(db, next(iter(ids)))
            for field in ("source", "source_id", "doc_type"):
                if field in meta and current[field] is not None and current[field] != meta[field]:
                    raise CorpusError("DOCUMENT_CONFLICT")
            return current
        if source_id or source_url:
            return None
        candidates = db.execute(_SELECT + """ WHERE d.persona_id=? AND v.content_hash=?
            AND d.source_id IS NULL AND d.source_url_key IS NULL""" + _LATEST,
            (self.persona_id, content_hash)).fetchall()
        if len(candidates) > 1:
            raise CorpusError("DOCUMENT_CONFLICT")
        if candidates:
            current = candidates[0]
            if any(key in meta and meta[key] != current[key] for key in _EVIDENCE):
                raise CorpusError("DOCUMENT_CONFLICT")
            return current
        return None

    def preview_identity(self, parsed: Parsed) -> str | None:
        with self._transaction() as db:
            row = self._match(db, parsed, _digest(parsed.body.encode()))
            return row["document_id"] if row else None

    def preview_import(self, parsed: Parsed) -> ImportPreview:
        content_hash = _digest(parsed.body.encode())
        with self._transaction() as db:
            current = self._match(db, parsed, content_hash)
            # For new documents the first file supplies the fallback title. Other
            # copies without an explicit title will inherit it when imported.
            record = self._record(parsed, current, content_hash, _now(), use_filename_title=False)
            return ImportPreview(current["document_id"] if current else None,
                                 record["source"], record["doc_type"], record["source_id"],
                                 url_key(record["source_url"]), record["version_hash"])

    def _record(self, parsed, current, content_hash, now, *, use_filename_title=True):
        fields = dict(current) if current else dict.fromkeys(_OPTIONAL)
        if not current:
            fallback_title = Path(parsed.filename).stem if use_filename_title else None
            fields.update(author=self.author, title=fallback_title, title_origin="filename",
                          doc_type="other", collected_at=now, collected_at_origin="imported")
        fields.update(parsed.metadata)
        if "title" in parsed.metadata:
            fields["title_origin"] = "metadata"
        if "collected_at" in parsed.metadata:
            fields["collected_at"] = parsed.metadata["collected_at"] or now
            fields["collected_at_origin"] = "provided" if parsed.metadata["collected_at"] else "imported"
        fields.update(
            persona_id=self.persona_id, document_id=current["document_id"] if current else f"DOC-{uuid4()}",
            version=current["version"] + 1 if current else 1, created_at=now,
            published_date=fields["published_at"][:10] if fields["published_at"] else None,
            content_hash=content_hash, raw_hash=_digest(parsed.raw), normalizer_version="v1",
            body_length=len(parsed.body))
        payload = {key: fields[key] for key in _EVIDENCE}
        fields["version_hash"] = _digest(json.dumps(payload, ensure_ascii=False, sort_keys=True,
                                                    separators=(",", ":")).encode())
        return fields

    def _isolate(self, db, document_id, version):
        # Only move an unregistered slot under the controlled archive. Pin both
        # parent directories while renaming so a symlink cannot redirect recovery.
        if not re.fullmatch(r"DOC-[A-Za-z0-9-]+", document_id):
            raise CorpusError("CORPUS_INTEGRITY_ERROR")
        if db.execute("SELECT 1 FROM document_versions WHERE document_id=? AND version=?",
                      (document_id, version)).fetchone():
            return
        with _directory(self.archive) as root:
            try:
                with _directory(document_id, root) as doc:
                    name = f"v{version:04d}"
                    os.stat(name, dir_fd=doc, follow_symlinks=False)
                    os.rename(name, f".orphan-{name}-{uuid4().hex}", src_dir_fd=doc, dst_dir_fd=doc)
            except FileNotFoundError:
                return

    def audit(self) -> dict:
        corrupt = []
        registered = set()
        unregistered = []
        with self._lock, self._transaction() as db:
            # The archive and database form one backup set, possibly spanning personas.
            for row in db.execute(_SELECT + " ORDER BY d.document_id,v.version"):
                doc_id, version = row["document_id"], row["version"]
                registered.add((doc_id, f"v{version:04d}"))
                try:
                    self._body(row)
                except CorpusError as exc:
                    if exc.code != "CORPUS_INTEGRITY_ERROR":
                        raise
                    corrupt.append({"document_id": doc_id, "version": version})
            with _directory(self.archive) as root, os.scandir(root) as entries:
                for entry in entries:
                    if not entry.name.startswith("DOC-"):
                        continue
                    if not entry.is_dir(follow_symlinks=False):
                        unregistered.append(entry.name)
                        continue
                    with _directory(entry.name, root) as doc, os.scandir(doc) as children:
                        empty = True
                        for child in children:
                            empty = False
                            if (entry.name, child.name) not in registered:
                                unregistered.append(f"{entry.name}/{child.name}")
                        if empty and not any(doc_id == entry.name for doc_id, _ in registered):
                            unregistered.append(entry.name)
        return {"checked_versions": len(registered), "corrupt_versions": corrupt,
                "unregistered_paths": sorted(unregistered)}

    def import_document(self, parsed: Parsed, expected_version: int | None = None) -> dict:
        content_hash = _digest(parsed.body.encode())
        with self._lock:
            written = None
            try:
                with self._transaction(write=True) as db:
                    current = self._match(db, parsed, content_hash)
                    version = current["version"] if current else 0
                    if expected_version is not None and version != expected_version:
                        raise CorpusError("VERSION_CONFLICT")
                    record = self._record(parsed, current, content_hash, _now())
                    parent = record["parent_document_id"]
                    if parent:
                        self._find(db, parent)
                        if parent == record["document_id"]:
                            raise CorpusError("INVALID_METADATA")
                    if current and current["version_hash"] == record["version_hash"]:
                        self._body(current)
                        return dict(result="duplicate", document_id=current["document_id"], version=version,
                                    content_changed=False)
                    doc_id, new_version = record["document_id"], record["version"]
                    self._isolate(db, doc_id, new_version)
                    paths = write_archive(self.archive, doc_id, new_version, parsed, _archive_metadata(record))
                    written = (doc_id, new_version)
                    record.update(raw_file_path=paths[0], file_path=paths[1],
                                  source_url_key=url_key(record["source_url"]) if record["source_url"] else None)
                    self._save(db, record, current)
                return dict(result="updated" if current else "created", document_id=doc_id, version=new_version,
                            content_changed=current is None or current["content_hash"] != content_hash)
            except Exception:
                if written:
                    # A failed commit may be ambiguous. Re-read through a fresh
                    # connection; if the DB itself is unavailable, leave it intact.
                    with self._transaction(write=True) as db:
                        self._isolate(db, *written)
                raise

    @staticmethod
    def _save(db, record, current):
        if current:
            db.execute("""UPDATE documents SET source=:source, source_id=:source_id, source_url_key=:source_url_key,
                latest_version=:version, updated_at=:created_at WHERE document_id=:document_id""", record)
        else:
            db.execute("""INSERT INTO documents(document_id, persona_id, source, source_id, doc_type, source_url_key,
                latest_version, created_at, updated_at) VALUES (:document_id,:persona_id,:source,:source_id,
                :doc_type,:source_url_key,:version,:created_at,:created_at)""", record)
        db.execute("""INSERT INTO document_versions(document_id,version,author,title,title_origin,source_snapshot,
            source_id_snapshot,source_url,published_at,published_date,collected_at,collected_at_origin,
            parent_document_id,raw_file_path,file_path,raw_hash,content_hash,version_hash,body_length,
            normalizer_version,created_at) VALUES (:document_id,:version,:author,:title,:title_origin,:source,
            :source_id,:source_url,:published_at,:published_date,:collected_at,:collected_at_origin,
            :parent_document_id,:raw_file_path,:file_path,:raw_hash,:content_hash,:version_hash,:body_length,
            :normalizer_version,:created_at)""", record)

    def _body(self, row):
        return read_archive(self.archive, row["raw_file_path"], row["file_path"], row["raw_hash"],
                            row["content_hash"], metadata=_archive_metadata(row))

    def get_document(self, document_id, version=None):
        with self._transaction() as db:
            row = self._find(db, document_id, version)
            return {**_public(row), "body": self._body(row)}

    def list_documents(self, filters: dict, limit=50, offset=0):
        if not 1 <= limit <= 200 or offset < 0:
            raise CorpusError("INVALID_METADATA")
        predicates = ["d.persona_id=?", "v.version=d.latest_version"]
        values = [self.persona_id]
        for clause, value in (("d.is_active=?", filters.get("is_active", True)),
                              ("d.doc_type=?", filters.get("doc_type")), ("d.source=?", filters.get("source")),
                              ("v.published_date>=?", filters.get("published_after")),
                              ("v.published_date<=?", filters.get("published_before"))):
            if value is not None:
                predicates.append(clause)
                values.append(value)
        query = _SELECT + " WHERE " + " AND ".join(predicates)
        with self._transaction() as db:
            total = db.execute("SELECT COUNT(*) FROM (" + query + ")", values).fetchone()[0]
            rows = db.execute(query + " ORDER BY d.created_at DESC,d.document_id ASC LIMIT ? OFFSET ?",
                              (*values, limit, offset))
            return {"total": total, "items": [_public(row) for row in rows]}

    def list_versions(self, document_id):
        with self._transaction() as db:
            self._find(db, document_id)
            return [_public(row) for row in db.execute(_SELECT + """ WHERE d.persona_id=? AND d.document_id=?
                ORDER BY v.version DESC""", (self.persona_id, document_id))]

    def set_active(self, document_id, is_active):
        with self._lock, self._transaction(write=True) as db:
            row = self._find(db, document_id)
            if bool(row["is_active"]) != is_active:
                db.execute("UPDATE documents SET is_active=?, updated_at=? WHERE document_id=?",
                           (is_active, _now(), document_id))
            return {"document_id": document_id, "is_active": is_active}

    def statistics(self):
        with self._transaction() as db:
            rows = db.execute("""SELECT doc_type,COUNT(*) AS docs,SUM(is_active) AS active,
                SUM(latest_version) AS versions FROM documents WHERE persona_id=? GROUP BY doc_type""",
                (self.persona_id,)).fetchall()
            count = sum(row["docs"] for row in rows)
            active = sum(row["active"] for row in rows)
            return dict(total_documents=count, active_documents=active, inactive_documents=count-active,
                        total_versions=sum(row["versions"] for row in rows),
                        by_type={row["doc_type"]: row["docs"] for row in rows})
