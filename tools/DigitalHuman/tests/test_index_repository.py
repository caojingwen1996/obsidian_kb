import hashlib

import pytest

from app.modules.corpus_text import CorpusError, parse_document
from app.repositories.corpus import CorpusRepository
from app.repositories.index import IndexRepository
from app.repositories.sqlite import SQLiteStore


@pytest.fixture
def repo(tmp_path):
    store = SQLiteStore(tmp_path / "data.db")
    store.open()
    corpus = CorpusRepository(store, tmp_path / "docs", "author", "作者")
    corpus.initialize()
    index = IndexRepository(store, corpus)
    index.initialize()
    yield index
    store.close()


CONFIG = dict(config_fingerprint="cfg", embedding_fingerprint="emb", chunker_fingerprint="chunk",
              dimension=2, embedding_model="test")


def initial(repo):
    repo.corpus.import_document(parse_document("原文".encode(), "article.md", "作者"))
    doc, = repo.snapshot(None)
    gen = repo.target("task1", "incremental", None, CONFIG, "collection")
    version = gen["index_version"]
    repo.activate(version, None)
    chunk = dict(chunk_id="c", point_id="p", chunk_no=0, start_offset=0, end_offset=2,
                 content_hash=hashlib.sha256("原文".encode()).hexdigest(), input_hash="hash")
    repo.stage(version, doc, [chunk], "task1")
    return version, doc


def test_stale_and_reactivation_visibility(repo):
    version, doc = initial(repo)
    assert repo.list_published_point_ids(version) == []
    repo.stored(version, ["p"])
    assert repo.publish(version, doc, "task1")
    repo.corpus.import_document(parse_document(f'---\ndocument_id: {doc["document_id"]}\n---\n修订'.encode(), "article.md", "作者"))
    assert repo.get_chunk(version, "c")["text"] == "原文"
    assert repo.get_chunk(version, "c")["stale"]
    assert repo.get_index_status()["coverage"]["stale_documents"] == 1
    assert repo.list_published_point_ids(version, {"published_after": "2024-01-01"}) == []
    repo.corpus.set_active(doc["document_id"], False)
    repo.corpus.set_active(doc["document_id"], True)
    assert repo.list_published_point_ids(version) == []


def test_rebuild_refuses_incomplete_or_changed_snapshot(repo):
    base, doc = initial(repo)
    generation = repo.target("task2", "rebuild", base, CONFIG, "collection")
    target = generation["index_version"]
    assert repo.target("task2", "rebuild", base, CONFIG, "collection") == generation
    with pytest.raises(CorpusError):
        repo.activate(target, base, [doc])
    repo.corpus.set_active(doc["document_id"], False)
    with pytest.raises(CorpusError, match="计划|范围") as err:
        repo.activate(target, base, [doc])
    assert err.value.code == "INDEX_PLAN_SUPERSEDED"
    assert repo.get_active_index()["index_version"] == base


def test_membership_changes_invalidate_in_flight_plan(repo):
    version, doc = initial(repo)
    repo.stored(version, ["p"])
    repo.corpus.set_active(doc["document_id"], False)
    repo.corpus.set_active(doc["document_id"], True)
    assert repo.snapshot(None) != [doc]
    assert not repo.publish(version, doc, "task1")
    assert repo.list_published_point_ids(version) == []
    fresh, = repo.snapshot(None)
    assert repo.publish(version, fresh, "task2")
    repo.fail(version, doc, "old-task", "INDEX_PLAN_SUPERSEDED")
    assert repo.list_published_point_ids(version) == ["p"]


def test_snapshot_filters_and_missing_point_revocation(repo):
    version, doc = initial(repo)
    repo.stored(version, ["p"])
    repo.publish(version, doc, "task1")
    generation = repo.get_active_index()
    with repo.read_snapshot(generation) as snapshot:
        assert repo.list_published_point_ids(snapshot, {"doc_type": "other"}) == ["p"]
        assert repo.list_published_point_ids(snapshot, {"source": "external"}) == []
        adjacent = repo.list_adjacent_chunks(version, doc["document_id"], 1, chunk_no=0)
        assert [c["text"] for c in adjacent] == ["原文"]
    with pytest.raises(CorpusError) as error:
        with repo.read_snapshot({**generation, "config_fingerprint": "unexpected"}):
            pytest.fail("stale vector space accepted")
    assert error.value.code == "INDEX_VERSION_CONFLICT"
    repo.missing(version, ["p"])
    assert repo.list_published_point_ids(snapshot) == []
    assert repo.get_document_index_status(doc["document_id"])["error_code"] == "INDEX_INTEGRITY_ERROR"


def test_fail_before_staging_can_recover(repo):
    repo.corpus.import_document(parse_document("证据".encode(), "article.md", "作者"))
    doc, = repo.snapshot(None)
    index = repo.target("task", "incremental", None, CONFIG, "collection")["index_version"]
    repo.activate(index, None)
    repo.fail(index, doc, "task", "CORPUS_INTEGRITY_ERROR")
    chunk = dict(chunk_id="chunk", point_id="point", chunk_no=0, start_offset=0, end_offset=2,
                 content_hash=hashlib.sha256("证据".encode()).hexdigest(), input_hash="input")
    repo.stage(index, doc, [chunk], "task")
    with pytest.raises(CorpusError) as error:
        repo.publish(index, doc, "task")
    assert error.value.code == "INDEX_INTEGRITY_ERROR"
    repo.stored(index, ["point"])
    assert repo.publish(index, doc, "task")
