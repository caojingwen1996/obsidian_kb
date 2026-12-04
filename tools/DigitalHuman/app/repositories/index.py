"""SQLite publication catalog. Qdrant writes and network calls run outside its transactions."""
import hashlib
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from app.modules.corpus_text import CorpusError
from app.repositories.corpus import CorpusRepository, _now
from app.repositories.sqlite import SQLiteStore


_CHUNK_FIELDS = ("chunk_id", "chunk_no", "start_offset", "end_offset", "heading",
                 "content_hash", "input_hash", "point_id")
_SNAPSHOT = """SELECT d.document_id, v.version,v.version_hash,v.content_hash,
    COALESCE(m.revision,0) AS membership_revision FROM documents d
    LEFT JOIN document_membership_revisions m USING(document_id)
    JOIN document_versions v ON v.document_id=d.document_id AND v.version=d.latest_version
    WHERE d.persona_id=? AND d.is_active=1"""
_VISIBLE = """ FROM chunks c JOIN document_index_builds b USING(index_version,document_id,document_version)
    JOIN index_versions i USING(index_version)
    JOIN documents d USING(document_id)
    JOIN document_versions v ON v.document_id=d.document_id AND v.version=c.document_version
    WHERE i.persona_id=? AND i.index_version=? AND i.status='active' AND d.is_active=1
    AND b.status='ready' AND b.is_published=1 AND c.point_status='stored'"""
_BUILD_KEY = "index_version=? AND document_id=? AND document_version=?"


def _generation(row):
    if row is None:
        return None
    record = dict(row)
    config = json.loads(record.pop("config_json"))
    return {**config, **record, "config": config}


class IndexRepository:
    def __init__(self, sqlite: SQLiteStore, corpus: CorpusRepository):
        self.sqlite = sqlite
        self.corpus = corpus
        self.persona = corpus.persona_id
        self.lock = corpus.lock

    @contextmanager
    def _db(self, write=False):
        try:
            with self.sqlite.transaction(write=write) as db:
                db.row_factory = sqlite3.Row
                yield db
        except (sqlite3.Error, RuntimeError) as exc:
            raise CorpusError("INDEX_STORAGE_ERROR", retryable=True) from exc

    def initialize(self):
        ddl = Path(__file__).with_name("index_schema.sql").read_text(encoding="utf-8")
        with self._db(True) as db:
            statement = ""
            for line in ddl.splitlines(keepends=True):
                statement += line
                if sqlite3.complete_statement(statement):
                    db.execute(statement)
                    statement = ""
            db.execute("""UPDATE document_index_builds SET status='interrupted',updated_at=?
                WHERE status IN ('pending','running') AND index_version IN
                (SELECT index_version FROM index_versions WHERE persona_id=?)""", (_now(), self.persona))

    def snapshot(self, document_ids=None, max_documents=None):
        with self._db() as db:
            if document_ids is None:
                sql = _SNAPSHOT + " ORDER BY d.document_id LIMIT ?"
                limit = -1 if max_documents is None else max_documents + 1
                docs = [dict(r) for r in db.execute(sql, (self.persona, limit))]
            else:
                ids = sorted(set(document_ids))
                if not ids or (max_documents is not None and len(ids) > max_documents):
                    raise CorpusError("INVALID_INDEX_REQUEST")
                docs = []
                for doc_id in ids:
                    row = db.execute(_SNAPSHOT + " AND d.document_id=?", (self.persona, doc_id)).fetchone()
                    if row is None:
                        self.corpus._find(db, doc_id)
                        raise CorpusError("DOCUMENT_INACTIVE")
                    docs.append(dict(row))
            if max_documents is not None and len(docs) > max_documents:
                raise CorpusError("INVALID_INDEX_REQUEST")
            return docs

    def _active(self, db):
        return _generation(db.execute("SELECT * FROM index_versions WHERE persona_id=? AND status='active'",
                                      (self.persona,)).fetchone())

    def get_active_index(self):
        with self._db() as db:
            return self._active(db)

    @contextmanager
    def read_snapshot(self, expected):
        """Pin publication and F01 membership through allowlist, search and evidence hydration."""
        with self.lock:
            active = self.get_active_index()
            if active is None or active["index_version"] != expected["index_version"] or (
                    active["config_fingerprint"] != expected["config_fingerprint"]):
                raise CorpusError("INDEX_VERSION_CONFLICT")
            yield active

    def list_versions(self):
        with self._db() as db:
            return [_generation(row) for row in db.execute(
                "SELECT * FROM index_versions WHERE persona_id=? ORDER BY rowid DESC", (self.persona,))]

    def target(self, task_id, mode, base_version, config, collection_base):
        with self._db(True) as db:
            active = self._active(db)
            active_id = active["index_version"] if active else None
            previous = db.execute("SELECT * FROM index_versions WHERE persona_id=? AND task_id=?",
                                  (self.persona, task_id)).fetchone()
            if previous and (active_id == base_version or active_id == previous["index_version"]):
                if previous["config_fingerprint"] != config["config_fingerprint"]:
                    raise CorpusError("INDEX_CONFIG_MISMATCH")
                return _generation(previous)
            if base_version != active_id:
                raise CorpusError("INDEX_VERSION_CONFLICT")
            if mode == "incremental" and active:
                if active["config_fingerprint"] != config["config_fingerprint"]:
                    raise CorpusError("INDEX_CONFIG_MISMATCH")
                return active
            number = db.execute("SELECT COALESCE(MAX(rowid),0)+1 FROM index_versions").fetchone()[0]
            index_version = f"IDX-{number:03d}"
            collection = collection_base if number == 1 else f"{collection_base}_{number}"
            db.execute("""INSERT INTO index_versions
                (index_version,task_id,base_version,persona_id,collection_name,status,config_json,
                 config_fingerprint,embedding_fingerprint,chunker_fingerprint,embedding_model,
                 dimension,distance,created_at) VALUES(?,?,?,?,?,'building',?,?,?,?,?,?,?,?)""",
                (index_version, task_id, base_version, self.persona, collection, json.dumps(config, sort_keys=True),
                 config["config_fingerprint"], config["embedding_fingerprint"], config["chunker_fingerprint"],
                 config["embedding_model"], config["dimension"], "cosine", _now()))
            row = db.execute("SELECT * FROM index_versions WHERE index_version=?", (index_version,)).fetchone()
            return _generation(row)

    def activate(self, index_version, base_version, documents=None):
        with self.lock, self._db(True) as db:
            active = self._active(db)
            if active and active["index_version"] == index_version:
                return
            if (active["index_version"] if active else None) != base_version:
                raise CorpusError("INDEX_VERSION_CONFLICT")
            if documents is not None:
                current = [dict(row) for row in db.execute(_SNAPSHOT + " ORDER BY d.document_id", (self.persona,))]
                if current != documents:
                    raise CorpusError("INDEX_PLAN_SUPERSEDED")
                ready = db.execute("""SELECT document_id,document_version,version_hash FROM document_index_builds
                    WHERE index_version=? AND is_published=1 ORDER BY document_id""", (index_version,))
                planned = [(d["document_id"], d["version"], d["version_hash"]) for d in documents]
                if [tuple(r) for r in ready] != planned:
                    raise CorpusError("INDEX_INTEGRITY_ERROR")
            db.execute("UPDATE index_versions SET status='retired' WHERE persona_id=? AND status='active'", (self.persona,))
            if not db.execute("""UPDATE index_versions SET status='active',published_at=?
                WHERE persona_id=? AND index_version=? AND status='building' AND base_version IS ?""",
                (_now(), self.persona, index_version, base_version)).rowcount:
                raise CorpusError("INDEX_VERSION_CONFLICT")
            # Other candidates on the previous active generation can no longer pass the base check.
            db.execute("""UPDATE index_versions SET status='failed' WHERE persona_id=?
                AND status='building' AND base_version IS ?""", (self.persona, base_version))

    def stage(self, index_version, doc, chunks, task_id):
        key = (index_version, doc["document_id"], doc["version"])
        if not chunks:
            raise CorpusError("CHUNKING_ERROR")
        with self._db(True) as db:
            db.execute("""INSERT INTO document_index_builds
                (index_version,document_id,document_version,version_hash,status,last_task_id,updated_at,expected_chunks)
                VALUES(?,?,?,?,'running',?,?,?) ON CONFLICT(index_version,document_id,document_version)
                DO UPDATE SET status='running',last_task_id=excluded.last_task_id,updated_at=excluded.updated_at,
                expected_chunks=excluded.expected_chunks,error_code=NULL WHERE is_published=0""", (*key, doc["version_hash"], task_id, _now(), len(chunks)))
            fields = ",".join(_CHUNK_FIELDS)
            expected = [tuple(c.get(f) for f in _CHUNK_FIELDS) for c in chunks]
            existing = [tuple(row) for row in db.execute(
                f"SELECT {fields} FROM chunks WHERE {_BUILD_KEY} ORDER BY chunk_no", key)]
            if existing and existing != expected:
                raise CorpusError("INDEX_INTEGRITY_ERROR")
            if not existing:
                db.executemany(f"""INSERT INTO chunks(index_version,document_id,document_version,{fields},point_status)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending')""", [(*key, *row) for row in expected])

    def get_chunks(self, index_version, document_id, version):
        with self._db() as db:
            return [dict(r) for r in db.execute(
                f"SELECT * FROM chunks WHERE {_BUILD_KEY} ORDER BY chunk_no", (index_version, document_id, version))]

    def published(self, index_version, doc):
        with self._db() as db:
            return bool(db.execute(f"SELECT 1 FROM document_index_builds WHERE {_BUILD_KEY} AND is_published=1",
                                   (index_version, doc["document_id"], doc["version"])).fetchone())

    def _point_status(self, index_version, point_ids, status):
        with self._db(True) as db:
            db.executemany("UPDATE chunks SET point_status=? WHERE index_version=? AND point_id=?",
                           [(status, index_version, pid) for pid in point_ids])

    def stored(self, index_version, point_ids):
        self._point_status(index_version, point_ids, "stored")

    def missing(self, index_version, point_ids):
        # A confirmed bad point invalidates the entire published document, atomically.
        ids = json.dumps(list(point_ids))
        with self.lock, self._db(True) as db:
            db.execute("""UPDATE document_index_builds SET is_published=0,status='failed',
                error_code='INDEX_INTEGRITY_ERROR',updated_at=? WHERE index_version=? AND is_published=1
                AND (document_id,document_version) IN (SELECT document_id,document_version FROM chunks
                WHERE index_version=? AND point_id IN (SELECT value FROM json_each(?)))""",
                (_now(), index_version, index_version, ids))
            db.execute("""UPDATE chunks SET point_status='missing' WHERE index_version=?
                AND point_id IN (SELECT value FROM json_each(?))""", (index_version, ids))

    def removed(self, index_version, point_ids):
        self._point_status(index_version, point_ids, "removed")

    def reusable(self, embedding_fingerprint, input_hash):
        with self._db() as db:
            return [dict(r) for r in db.execute("""SELECT c.*,i.collection_name,d.persona_id,d.doc_type,
                v.source_snapshot AS source,v.published_date FROM chunks c JOIN index_versions i USING(index_version)
                JOIN documents d USING(document_id) JOIN document_versions v
                ON v.document_id=d.document_id AND v.version=c.document_version
                WHERE i.persona_id=? AND i.embedding_fingerprint=? AND c.input_hash=? AND c.point_status='stored'""",
                (self.persona, embedding_fingerprint, input_hash))]

    def publish(self, index_version, doc, task_id):
        key = (index_version, doc["document_id"], doc["version"])
        with self.lock, self._db(True) as db:
            current = db.execute(_SNAPSHOT + " AND d.document_id=?", (self.persona, doc["document_id"])).fetchone()
            generation = db.execute("SELECT * FROM index_versions WHERE persona_id=? AND index_version=?",
                                    (self.persona, index_version)).fetchone()
            if generation is None or generation["status"] not in ("active", "building"):
                raise CorpusError("INDEX_VERSION_CONFLICT")
            active = self._active(db)
            if generation["status"] == "building" and generation["base_version"] != (active["index_version"] if active else None):
                raise CorpusError("INDEX_VERSION_CONFLICT")
            if current is None or dict(current) != doc:
                db.execute(f"""UPDATE document_index_builds SET status='superseded',updated_at=?
                    WHERE {_BUILD_KEY} AND is_published=0""", (_now(), *key))
                return False
            build = db.execute(f"SELECT * FROM document_index_builds WHERE {_BUILD_KEY}", key).fetchone()
            count = db.execute(f"SELECT count(*) FROM chunks WHERE {_BUILD_KEY} AND point_status='stored'", key).fetchone()[0]
            if not build or not count or count != build["expected_chunks"] or build["version_hash"] != doc["version_hash"]:
                raise CorpusError("INDEX_INTEGRITY_ERROR")
            db.execute("""UPDATE document_index_builds SET status='superseded',is_published=0,updated_at=?
                WHERE index_version=? AND document_id=? AND document_version!=? AND is_published=1""", (_now(), *key))
            db.execute(f"""UPDATE document_index_builds SET status='ready',is_published=1,published_at=?,
                updated_at=?,last_task_id=?,error_code=NULL WHERE {_BUILD_KEY}""", (_now(), _now(), task_id, *key))
            return True

    def fail(self, index_version, doc, task_id, code):
        status = "superseded" if code == "INDEX_PLAN_SUPERSEDED" else "failed"
        with self.lock, self._db(True) as db:
            db.execute("""INSERT INTO document_index_builds (index_version,document_id,document_version,
                version_hash,status,last_task_id,error_code,updated_at) VALUES(?,?,?,?,?,?,?,?)
                ON CONFLICT(index_version,document_id,document_version) DO UPDATE SET is_published=0,status=excluded.status,
                last_task_id=excluded.last_task_id,error_code=excluded.error_code,updated_at=excluded.updated_at
                WHERE is_published=0 OR excluded.status!='superseded'""",
                (index_version, doc["document_id"], doc["version"], doc["version_hash"], status, task_id, code, _now()))

    def published_documents(self, index_version):
        with self._db() as db:
            return [dict(r) for r in db.execute("""SELECT b.document_id,v.version,v.version_hash,v.content_hash
                FROM document_index_builds b JOIN documents d USING(document_id) JOIN document_versions v
                ON v.document_id=d.document_id AND v.version=b.document_version
                WHERE b.index_version=? AND b.is_published=1 AND d.is_active=1 AND d.persona_id=?
                ORDER BY b.document_id""", (index_version, self.persona))]

    def obsolete_point_ids(self, index_version, document_id):
        with self._db() as db:
            return [r[0] for r in db.execute("""SELECT c.point_id FROM chunks c JOIN document_index_builds b
                USING(index_version,document_id,document_version) WHERE b.index_version=? AND b.document_id=?
                AND b.is_published=0 AND b.status='superseded' AND c.point_status='stored'""", (index_version, document_id))]

    def list_published_point_ids(self, snapshot, filters=None):
        version = snapshot["index_version"] if isinstance(snapshot, dict) else snapshot
        filters = filters or {}
        clauses = {"source": "v.source_snapshot=?", "doc_type": "d.doc_type=?",
                   "published_after": "v.published_date>=?", "published_before": "v.published_date<=?",
                   "document_id": "c.document_id=?"}
        if set(filters) - clauses.keys():
            raise CorpusError("INVALID_INDEX_REQUEST")
        sql = "SELECT c.point_id" + _VISIBLE
        params = [self.persona, version]
        for key, clause in clauses.items():
            if filters.get(key) is not None:
                sql += " AND " + clause
                params.append(filters[key])
        with self._db() as db:
            return [r[0] for r in db.execute(sql + " ORDER BY c.document_id,c.chunk_no", params)]

    def _materialize(self, rows):
        if not rows:
            return []
        first = rows[0]
        doc = self.corpus.get_document(first["document_id"], first["document_version"])
        result = []
        for row in rows:
            text = doc["body"][row["start_offset"]:row["end_offset"]]
            if (row["end_offset"] > len(doc["body"]) or
                    hashlib.sha256(text.encode()).hexdigest() != row["content_hash"]):
                raise CorpusError("INDEX_INTEGRITY_ERROR")
            result.append({**dict(row), "text": text, "title": doc["title"], "source": doc["source"],
                           "published_date": doc["published_date"], "latest_version": doc["latest_version"],
                           "stale": row["document_version"] != doc["latest_version"]})
        return result

    def get_chunk(self, index_version, chunk_id):
        with self.lock, self._db() as db:
            rows = db.execute("SELECT c.*" + _VISIBLE + " AND c.chunk_id=?",
                              (self.persona, index_version, chunk_id)).fetchall()
            if not rows:
                raise CorpusError("CHUNK_NOT_FOUND")
            return self._materialize(rows)[0]

    def list_adjacent_chunks(self, index_version, document_id, document_version, chunk_no, radius=1):
        if radius < 0:
            raise CorpusError("INVALID_INDEX_REQUEST")
        with self.lock, self._db() as db:
            rows = db.execute("SELECT c.*" + _VISIBLE + """ AND c.document_id=? AND c.document_version=?
                AND c.chunk_no BETWEEN ? AND ? ORDER BY c.chunk_no""",
                (self.persona, index_version, document_id, document_version, chunk_no - radius, chunk_no + radius)).fetchall()
            return self._materialize(rows)

    def _document_statuses(self, db, active, ids=None, *, enabled=False):
        sql = """SELECT d.document_id,d.latest_version,d.is_active,
            p.document_version AS published_document_version,COALESCE(p.expected_chunks,0) AS published_chunk_count,
            l.error_code, COALESCE(l.status,'not_indexed') AS index_status
            FROM documents d LEFT JOIN document_index_builds p ON p.document_id=d.document_id
            AND p.index_version=? AND p.is_published=1
            LEFT JOIN document_index_builds l ON l.document_id=d.document_id AND l.document_version=d.latest_version
            AND l.index_version=? WHERE d.persona_id=?"""
        params = [active, active, self.persona]
        if enabled:
            sql += " AND d.is_active=1"
        if ids is not None:
            sql += " AND d.document_id IN (SELECT value FROM json_each(?))"
            params.append(json.dumps(list(ids)))
        for row in db.execute(sql, params):
            published = row["published_document_version"]
            yield {**dict(row), "index_version": active, "is_active": bool(row["is_active"]),
                   "is_searchable": published is not None and bool(row["is_active"]),
                   "stale": published is not None and published != row["latest_version"]}

    def get_document_index_statuses(self, document_ids):
        with self._db() as db:
            active = self._active(db)
            version = active["index_version"] if active else None
            return {d["document_id"]: d for d in self._document_statuses(db, version, document_ids)}

    def get_document_index_status(self, document_id):
        statuses = self.get_document_index_statuses([document_id])
        if document_id not in statuses:
            raise CorpusError("DOCUMENT_NOT_FOUND")
        return statuses[document_id]

    def get_index_status(self):
        with self._db() as db:
            active = self._active(db) or {}
            fields = ("index_version", "collection_name", "config_fingerprint", "embedding_model", "dimension")
            coverage = dict(active_documents=0, published_documents=0, current_documents=0, stale_documents=0,
                            unindexed_documents=0, latest_build_failed_documents=0, published_chunks=0)
            for d in self._document_statuses(db, active.get("index_version"), enabled=True):
                coverage["active_documents"] += 1
                coverage["latest_build_failed_documents"] += d["index_status"] == "failed"
                if d["published_document_version"] is None:
                    coverage["unindexed_documents"] += 1
                else:
                    coverage["published_documents"] += 1
                    coverage["published_chunks"] += d["published_chunk_count"]
                    coverage["stale_documents" if d["stale"] else "current_documents"] += 1
            return {**{f: active.get(f) for f in fields}, "status": active.get("status", "not_initialized"),
                    "coverage": coverage}
