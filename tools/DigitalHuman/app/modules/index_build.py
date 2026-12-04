"""Build and verify version-pinned corpus indexes using the shared local stores."""

from dataclasses import replace
from itertools import batched
from threading import Event
from time import monotonic

from qdrant_client import models

from app.modules.corpus_text import CorpusError
from app.modules.index_text import make_chunks_from_config, semantic_config
from app.providers.embedding import SiliconFlowEmbedding, embed_batch
from app.providers.index_vectors import IndexVectors, matches, payload


_CONFIRMED_DAMAGE = {"INDEX_INTEGRITY_ERROR", "CORPUS_INTEGRITY_ERROR"}
_GLOBAL_ERRORS = {"EMBEDDING_AUTH_ERROR", "EMBEDDING_NOT_CONFIGURED", "EMBEDDING_RESPONSE_INVALID",
                  "EMBEDDING_RATE_LIMIT", "EMBEDDING_SERVICE_ERROR", "VECTOR_STORE_ERROR",
                  "STORAGE_ERROR", "INDEX_STORAGE_ERROR", "INDEX_CONFIG_MISMATCH", "EMBEDDING_TIMEOUT"}
_CHUNK_FIELDS = ("point_id", "chunk_id", "chunk_no", "start_offset", "end_offset", "content_hash",
                 "input_hash", "document_id", "document_version", "index_version")


class IndexBuilder:
    def __init__(self, repo, vectors, settings, provider):
        self.repo = repo
        self.vectors = vectors
        self.points = IndexVectors(vectors)
        self.settings = settings
        self.provider = provider
        self.stop_event = Event()

    def _check_stop(self):
        if self.stop_event.is_set():
            raise CorpusError("TASK_INTERRUPTED", retryable=True)

    def _runtime(self):
        return {
            "embedding": self.settings.embedding.model_dump(include={
                "batch_size", "timeout_seconds", "max_retries", "retry_base_seconds", "retry_max_wait_seconds"
            }),
            "indexing": self.settings.indexing.model_dump(),
        }

    def plan(self, mode, document_ids, expected_index_version):
        if mode not in {"incremental", "rebuild"} or document_ids == [] or (
                mode == "rebuild" and document_ids is not None):
            raise CorpusError("INVALID_INDEX_REQUEST")
        if self.provider is None:
            raise CorpusError("EMBEDDING_NOT_CONFIGURED")
        config = semantic_config(self.settings)
        with self.repo.lock:
            active = self.repo.get_active_index()
            base = active["index_version"] if active else None
            if expected_index_version is not None and base != expected_index_version:
                raise CorpusError("INDEX_VERSION_CONFLICT")
            if mode == "incremental" and active and config["config_fingerprint"] != active["config_fingerprint"]:
                raise CorpusError("INDEX_CONFIG_MISMATCH")
            limit = self.settings.indexing.max_incremental_documents if mode == "incremental" else None
            ids = sorted(set(document_ids)) if document_ids is not None else None
            documents = self.repo.snapshot(ids, limit)
        return dict(mode=mode, base_version=base, config=config, documents=documents,
                    collection_base=self.settings.collection, runtime=self._runtime())

    def _check_base(self, plan, root_task_id):
        if self.provider is None:
            raise CorpusError("EMBEDDING_NOT_CONFIGURED")
        if plan["config"]["config_fingerprint"] != semantic_config(self.settings)["config_fingerprint"]:
            raise CorpusError("INDEX_CONFIG_MISMATCH")
        active = self.repo.get_active_index()
        if (active["index_version"] if active else None) != plan["base_version"]:
            if not active or active["task_id"] != root_task_id:
                raise CorpusError("INDEX_VERSION_CONFLICT")

    def validate_retry(self, plan, root_task_id):
        with self.repo.lock:
            self._check_base(plan, root_task_id)
            ids = [d["document_id"] for d in plan["documents"]]
            try:
                docs = self.repo.snapshot() if plan["mode"] == "rebuild" else (self.repo.snapshot(ids) if ids else [])
            except CorpusError as exc:
                if exc.code not in {"DOCUMENT_NOT_FOUND", "DOCUMENT_INACTIVE"}:
                    raise
                raise CorpusError("INDEX_PLAN_SUPERSEDED") from None
            if docs != plan["documents"]:
                raise CorpusError("INDEX_PLAN_SUPERSEDED")

    def collection_available(self, generation):
        try:
            self.points.ensure(generation)
        except CorpusError:
            return False
        return True

    def _chunks(self, gen, doc, *, require_current=False):
        document = self.repo.corpus.get_document(doc["document_id"], doc["version"])
        if document["version_hash"] != doc["version_hash"] or document["content_hash"] != doc["content_hash"]:
            raise CorpusError("CORPUS_INTEGRITY_ERROR")
        if require_current and (not document["is_active"] or document["latest_version"] != doc["version"]):
            raise CorpusError("INDEX_PLAN_SUPERSEDED")
        return make_chunks_from_config(document, gen["index_version"], gen["config"])

    def _verify_points(self, gen, chunks):
        for batch in batched(chunks, self.settings.indexing.verify_batch_size):
            self._check_stop()
            points = self.points.retrieve(gen["collection_name"], [c["point_id"] for c in batch])
            invalid = [c["point_id"] for c in batch
                       if not matches(points.get(c["point_id"]), payload(c, gen["embedding_fingerprint"]),
                                      gen["dimension"])]
            if invalid:
                self.repo.missing(gen["index_version"], invalid)
                raise CorpusError("INDEX_INTEGRITY_ERROR")

    def _verify_document(self, gen, doc, chunks):
        saved = self.repo.get_chunks(gen["index_version"], doc["document_id"], doc["version"])
        if len(saved) != len(chunks) or any(
            a["point_status"] != "stored" or any(a[key] != b[key] for key in _CHUNK_FIELDS)
            for a, b in zip(saved, chunks)
        ):
            raise CorpusError("INDEX_INTEGRITY_ERROR")
        self._verify_points(gen, chunks)

    def _copy_vector(self, gen, chunk):
        if not self.settings.indexing.reuse_existing_vectors:
            return None
        for old in self.repo.reusable(gen["embedding_fingerprint"], chunk["input_hash"]):
            point_id = old["point_id"]
            if point_id == chunk["point_id"]:
                continue
            candidates = self.points.retrieve(old["collection_name"], [point_id], optional_collection=True)
            if candidates is None:
                continue
            point = candidates.get(point_id)
            if matches(point, payload(old, gen["embedding_fingerprint"]), gen["dimension"]):
                return point.vector
            self.repo.missing(old["index_version"], [point_id])
        return None

    def _write_batch(self, gen, chunks, result):
        collection = gen["collection_name"]
        fingerprint = gen["embedding_fingerprint"]
        existing = self.points.retrieve(collection, [c["point_id"] for c in chunks])
        by_input = {}
        vectors = {}
        for chunk in chunks:
            if matches(existing.get(chunk["point_id"]), payload(chunk, fingerprint), gen["dimension"]):
                result["vectors_reused"] += 1
                continue
            key = chunk["input_hash"]
            if key not in by_input:
                copied = self._copy_vector(gen, chunk)
                if copied is not None:
                    vectors[key] = copied
            by_input.setdefault(key, []).append(chunk)

        missing = [key for key in by_input if key not in vectors]
        if missing:
            self._check_stop()
            result["vectors_requested"] += len(missing)
            values = embed_batch(self.provider, [by_input[k][0]["input_text"] for k in missing],
                                 self.settings, result["usage"], stop_event=self.stop_event)
            vectors.update(zip(missing, values, strict=True))
        writes = [models.PointStruct(id=c["point_id"], vector=vectors[key], payload=payload(c, fingerprint))
                  for key, items in by_input.items() for c in items]
        if writes:
            self.points.write(collection, writes)
            result["chunks_written"] += len(writes)
            result["vectors_reused"] += len(writes) - len(missing)
        self._verify_points(gen, chunks)
        self.repo.stored(gen["index_version"], [c["point_id"] for c in chunks])

    def _clean(self, gen, doc, result):
        if not self.settings.indexing.cleanup_superseded_points:
            return
        try:
            with self.repo.lock:
                ids = self.repo.obsolete_point_ids(gen["index_version"], doc["document_id"])
                for batch in batched(ids, self.settings.indexing.write_batch_size):
                    self.points.remove(gen["collection_name"], list(batch))
                    if self.points.retrieve(gen["collection_name"], list(batch)):
                        raise CorpusError("INDEX_INTEGRITY_ERROR")
                    self.repo.removed(gen["index_version"], list(batch))
        except CorpusError as exc:
            result["warnings"].append({"document_id": doc["document_id"], "code": exc.code, "retryable": exc.retryable})

    def _build_document(self, gen, doc, task_id, result):
        version = gen["index_version"]
        published = self.repo.published(version, doc)
        try:
            chunks = self._chunks(gen, doc, require_current=True)
            if published:
                self._verify_document(gen, doc, chunks)
                with self.repo.lock:
                    try:
                        current = self.repo.snapshot([doc["document_id"]])
                    except CorpusError as exc:
                        if exc.code != "DOCUMENT_INACTIVE":
                            raise
                        current = []
                    if current != [doc] or not self.repo.published(version, doc):
                        raise CorpusError("INDEX_PLAN_SUPERSEDED")
                self._clean(gen, doc, result)
                return "skipped"
            self.repo.stage(version, doc, chunks, task_id)
            batch_size = min(self.settings.embedding.batch_size, self.settings.indexing.write_batch_size)
            for batch in batched(chunks, batch_size):
                self._check_stop()
                self._write_batch(gen, batch, result)
            self._verify_document(gen, doc, chunks)
            # Read the immutable evidence again after the potentially slow network work.
            self._chunks(gen, doc, require_current=True)
            self._check_stop()
            if not self.repo.publish(version, doc, task_id):
                raise CorpusError("INDEX_PLAN_SUPERSEDED")
        except CorpusError as exc:
            if exc.code != "TASK_INTERRUPTED" and (not published or exc.code in _CONFIRMED_DAMAGE):
                self.repo.fail(version, doc, task_id, exc.code)
            raise
        self._clean(gen, doc, result)
        return "published"

    def execute(self, task_id, plan, progress_callback):
        runtime = plan["runtime"]
        if runtime != self._runtime():
            # Retry the original task with its recorded batching and retry budget.
            settings = replace(self.settings,
                embedding=self.settings.embedding.model_copy(update=runtime["embedding"]),
                indexing=self.settings.indexing.model_copy(update=runtime["indexing"]))
            provider = SiliconFlowEmbedding(settings) if isinstance(self.provider, SiliconFlowEmbedding) else self.provider
            worker = IndexBuilder(self.repo, self.vectors, settings, provider)
            worker.stop_event = self.stop_event
            return worker._execute(task_id, plan, progress_callback)
        return self._execute(task_id, plan, progress_callback)

    def _execute(self, task_id, plan, progress_callback):
        started = monotonic()
        self._check_stop()
        self._check_base(plan, task_id)
        mode, docs, base = plan["mode"], plan["documents"], plan["base_version"]
        gen = self.repo.target(task_id, mode, base, plan["config"], plan["collection_base"])
        version = gen["index_version"]
        self.points.ensure(gen, create=gen["status"] == "building")
        active = self.repo.get_active_index()
        if mode == "incremental" and not active:
            self._check_stop()
            self.repo.activate(version, base)
        progress = dict(unit="document", total=len(docs), processed=0, published=0,
                        skipped=0, superseded=0, failed=0)
        result = dict(mode=mode, index_version=version, index_activated=mode == "incremental",
                      config_fingerprint=gen["config_fingerprint"], embedding_model=gen["embedding_model"],
                      runtime=plan["runtime"], chunks_written=0, vectors_requested=0, vectors_reused=0,
                      errors=[], warnings=[], usage=dict(api_attempts=0, reported_input_tokens=0,
                      unreported_attempts=0, estimated_cost_cny=None))
        progress_callback(dict(progress))
        for doc in docs:
            self._check_stop()
            stop = False
            try:
                status = self._build_document(gen, doc, task_id, result)
            except CorpusError as exc:
                if exc.code == "TASK_INTERRUPTED":
                    raise
                status = "superseded" if exc.code == "INDEX_PLAN_SUPERSEDED" else "failed"
                result["errors"].append({"document_id": doc["document_id"], "code": exc.code, "retryable": exc.retryable})
                stop = exc.code in _GLOBAL_ERRORS
            progress[status] += 1
            progress["processed"] += 1
            progress_callback(dict(progress))
            if stop:
                break
        if mode == "rebuild" and not result["errors"]:
            try:
                self._check_stop()
                for doc in docs:
                    self._verify_document(gen, doc, self._chunks(gen, doc, require_current=True))
                self._check_stop()
                if gen["status"] != "active":
                    self.repo.activate(version, base, docs)
                result["index_activated"] = True
            except CorpusError as exc:
                if exc.code == "TASK_INTERRUPTED":
                    raise
                result["errors"].append({"code": exc.code, "retryable": exc.retryable})
        result["elapsed_seconds"] = round(monotonic() - started, 4)
        return result

    def check_integrity(self, actual_task_id=None, progress_callback=None):
        report = {"index_version": None, "checked_documents": 0, "errors": []}
        gen = self.repo.get_active_index()
        if not gen:
            return report
        version = report["index_version"] = gen["index_version"]
        self.points.ensure(gen)
        documents = self.repo.published_documents(version)
        progress = dict(unit="document", total=len(documents), processed=0, checked=0, failed=0)
        if progress_callback:
            progress_callback(dict(progress))
        for doc in documents:
            self._check_stop()
            try:
                self._verify_document(gen, doc, self._chunks(gen, doc))
            except CorpusError as exc:
                if exc.code not in _CONFIRMED_DAMAGE:
                    raise
                self.repo.fail(version, doc, actual_task_id or "integrity-check", exc.code)
                progress["failed"] += 1
                report["errors"].append({"document_id": doc["document_id"], "code": exc.code, "retryable": exc.retryable})
            else:
                progress["checked"] += 1
            report["checked_documents"] += 1
            progress["processed"] += 1
            if progress_callback:
                progress_callback(dict(progress))
        return report
