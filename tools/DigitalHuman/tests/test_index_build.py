from uuid import uuid4

import pytest
from qdrant_client import models

from app.core.config import load_settings
from app.core.resources import Resources
from app.modules.corpus_text import CorpusError, parse_document
from app.modules.index_build import IndexBuilder
from app.repositories.corpus import CorpusRepository
from app.repositories.index import IndexRepository


class Embeddings:
    def __init__(self, dimension):
        self.dimension = dimension
        self.calls = []

    def embed(self, texts):
        self.calls.extend(texts)
        return [[1.0] * self.dimension for _ in texts]


@pytest.fixture
def build(config_path):
    settings = load_settings(config_path)
    with Resources(settings.sqlite_path, settings.qdrant_path) as resources:
        corpus = CorpusRepository(resources.sqlite, settings.archive, settings.persona_id, settings.author)
        corpus.initialize()
        repo = IndexRepository(resources.sqlite, corpus)
        repo.initialize()
        yield IndexBuilder(repo, resources.vectors, settings, Embeddings(settings.embedding.dimension))


def ingest(build, text="原文", header=""):
    return build.repo.corpus.import_document(parse_document(
        f"---\ntitle: 标题\n{header}---\n{text}".encode(), "test.md", build.settings.author,
    ))["document_id"]


def run(build, mode="incremental"):
    progress = []
    result = build.execute(str(uuid4()), build.plan(mode, None, None), progress.append)
    return result, progress[-1]


def test_index_repeat_reuse_and_atomic_generation(build):
    doc_id = ingest(build)
    first, progress = run(build)
    assert not first["errors"] and progress["published"] == 1
    assert first["vectors_requested"] == 1
    second, progress = run(build)
    assert not second["errors"] and progress["skipped"] == 1
    assert first["index_version"] == second["index_version"]
    ingest(build, header=f"document_id: {doc_id}\npublished_at: 2026-11-20\n")
    changed, progress = run(build)
    assert changed["vectors_reused"] == 1 and progress["published"] == 1
    rebuilt, progress = run(build, "rebuild")
    assert rebuilt["index_activated"] and rebuilt["index_version"] != first["index_version"]
    assert rebuilt["vectors_reused"] == 1
    assert len(build.provider.calls) == 1
    assert build.repo.get_document_index_status(doc_id)["published_document_version"] == 2


def test_integrity_revokes_missing_point_and_explicit_build_repairs(build):
    doc_id = ingest(build)
    result, _ = run(build)
    gen = build.repo.get_active_index()
    chunk, = build.repo.get_chunks(result["index_version"], doc_id, 1)
    build.vectors.call(lambda c: c.delete(gen["collection_name"], models.PointIdsList(points=[chunk["point_id"]])))
    report = build.check_integrity()
    assert report["errors"][0]["code"] == "INDEX_INTEGRITY_ERROR"
    assert build.repo.get_document_index_status(doc_id)["published_document_version"] is None
    repaired, _ = run(build)
    assert repaired["vectors_requested"] == 1 and not repaired["errors"]


def test_rebuild_with_new_document_leaves_old_generation_active(build):
    ingest(build)
    old, _ = run(build)
    plan = build.plan("rebuild", None, None)
    ingest(build, text="新增内容", header="source_id: '2'\nsource: 测试\n")
    with pytest.raises(CorpusError) as exc:
        build.validate_retry(plan, "test-task")
    assert exc.value.code == "INDEX_PLAN_SUPERSEDED"
    result = build.execute("test-task", plan, lambda p: None)
    assert result["errors"] and not result["index_activated"]
    assert build.repo.get_active_index()["index_version"] == old["index_version"]


def test_retry_uses_first_successful_batch_checkpoint(build, monkeypatch):
    from dataclasses import replace

    build.settings = replace(build.settings,
        embedding=build.settings.embedding.model_copy(update={"batch_size": 1}))
    ingest(build, text="甲" * 800 + "乙" * 800 + "丙" * 800)
    plan = build.plan("incremental", None, None)
    original = build.provider.embed
    requested = []

    def interrupted(texts):
        requested.extend(texts)
        if len(requested) == 2:
            raise TimeoutError()
        return original(texts)

    monkeypatch.setattr(build.provider, "embed", interrupted)
    first = build.execute("root-id", plan, lambda p: None)
    assert first["errors"][0]["code"] == "EMBEDDING_TIMEOUT"
    completed = requested[0]
    requested.clear()
    def recover(texts):
        requested.extend(texts)
        return original(texts)
    monkeypatch.setattr(build.provider, "embed", recover)
    build.validate_retry(plan, "root-id")
    second = build.execute("root-id", plan, lambda p: None)
    assert second["vectors_reused"] >= 1 and completed not in requested
    assert not second["errors"]


def test_edit_during_embedding_never_publishes_obsolete_target(build, monkeypatch):
    doc = ingest(build)
    old, _ = run(build)
    ingest(build, text="第二版", header=f"document_id: {doc}\n")
    embed = build.provider.embed
    def change(texts):
        ingest(build, text="第三版", header=f"document_id: {doc}\n")
        return embed(texts)

    monkeypatch.setattr(build.provider, "embed", change)
    failed, progress = run(build)
    assert failed["index_version"] == old["index_version"]
    assert failed["errors"][0]["code"] == "INDEX_PLAN_SUPERSEDED"
    assert progress["superseded"] == 1
    state = build.repo.get_document_index_status(doc)
    assert state["published_document_version"] == 1 and state["stale"]


def test_incremental_rejects_missing_active_collection(build):
    ingest(build)
    run(build)
    gen = build.repo.get_active_index()
    build.vectors.call(lambda client: client.delete_collection(gen["collection_name"]))
    with pytest.raises(CorpusError) as exc:
        run(build)
    assert exc.value.code == "VECTOR_STORE_ERROR"
    assert not build.collection_available(gen)


def test_reuse_rejects_and_withdraws_corrupt_source(build):
    first = ingest(build, header="source: manual\nsource_id: one\n")
    run(build)
    active = build.repo.get_active_index()
    point, = build.repo.get_chunks(active["index_version"], first, 1)
    build.vectors.call(lambda client: client.delete(active["collection_name"], [point["point_id"]]))
    second = ingest(build, header="source: manual\nsource_id: two\n")
    result = build.execute("another-task", build.plan("incremental", [second], None), lambda p: None)
    assert not result["errors"] and result["vectors_requested"] == 1
    assert not build.repo.get_document_index_status(first)["is_searchable"]


def test_retry_cleanup_after_successful_publish(build, monkeypatch):
    doc = ingest(build)
    first, _ = run(build)
    old, = build.repo.get_chunks(first["index_version"], doc, 1)
    ingest(build, text="修订", header=f"document_id: {doc}\n")
    def unavailable(*args):
        raise CorpusError("VECTOR_STORE_ERROR", retryable=True)
    with monkeypatch.context() as patch:
        patch.setattr(build.points, "remove", unavailable)
        changed, progress = run(build)
    assert progress["published"] == 1 and changed["warnings"]
    assert build.repo.get_chunks(first["index_version"], doc, 1)[0]["point_status"] == "stored"
    retried, progress = run(build)
    assert not retried["warnings"] and progress["skipped"] == 1
    assert build.repo.get_chunks(first["index_version"], doc, 1)[0]["point_status"] == "removed"
    assert build.points.retrieve(build.repo.get_active_index()["collection_name"], [old["point_id"]]) == {}


def test_failed_task_retains_provider_retryable(build, monkeypatch):
    ingest(build)
    def invalid(texts):
        raise CorpusError("EMBEDDING_SERVICE_ERROR", retryable=False)
    monkeypatch.setattr(build.provider, "embed", invalid)
    failed, _ = run(build)
    assert failed["errors"][0]["retryable"] is False
