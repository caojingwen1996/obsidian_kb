import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.modules.corpus_text import CorpusError, parse_document
from app.repositories.corpus import CorpusRepository
from app.repositories.sqlite import SQLiteStore


@pytest.fixture
def repo(tmp_path):
    sqlite = SQLiteStore(tmp_path / "corpus.db")
    sqlite.open()
    try:
        store = CorpusRepository(sqlite, tmp_path / "documents", "p", "作者")
        store.initialize()
        yield store
    finally:
        sqlite.close()


def document(body, header="", filename="source.md"):
    text = f"---\n{header}\n---\n{body}" if header else body
    return parse_document(text.encode("utf-8"), filename, "作者")


def test_identity_enrichment_and_version_history(repo):
    entry = repo.import_document(document("首稿", "source: site\nsource_url: https://DOMAIN.test:443/post"))
    doc_id = entry["document_id"]
    revised = document("修订", f"document_id: {doc_id}\nsource_id: '7'")
    assert repo.import_document(revised, expected_version=1)["version"] == 2
    assert repo.preview_identity(document("再次", "source: site\nsource_id: '7'")) == doc_id
    repo.set_active(doc_id, False)
    old = repo.get_document(doc_id, 1)
    assert old["body"] == "首稿" and old["source_id"] is None and not old["is_active"]
    assert repo.get_document(doc_id)["source_url"] == "https://DOMAIN.test:443/post"
    with pytest.raises(CorpusError) as exc:
        repo.import_document(revised, expected_version=1)
    assert exc.value.code == "VERSION_CONFLICT"
    assert repo.import_document(document("首稿", f"document_id: {doc_id}"))["version"] == 3
    assert not repo.get_document(doc_id)["is_active"]
    assert repo.list_documents({}) == {"total": 0, "items": []}
    assert repo.statistics() == dict(total_documents=1, active_documents=0, inactive_documents=1,
                                     total_versions=3, by_type={"other": 1})


def test_conflicting_source_keys_and_separate_provenance(repo):
    first = repo.import_document(document("相同", "source: site\nsource_id: '1'\nsource_url: https://d.test/a"))
    second = repo.import_document(document("相同", "source: site\nsource_id: '2'\nsource_url: https://d.test/b"))
    assert first["document_id"] != second["document_id"]
    for ids in ("source_id: '1'\nsource_url: https://D.test:443/b",
                f"document_id: {first['document_id']}\nsource_id: '3'"):
        with pytest.raises(CorpusError) as exc:
            repo.import_document(document("修订", f"source: site\n{ids}"))
        assert exc.value.code == "DOCUMENT_CONFLICT"
    assert repo.import_document(document("相同"))["result"] == "created"
    assert repo.import_document(document("相同", filename="renamed.md"))["result"] == "duplicate"
    with pytest.raises(CorpusError) as exc:
        repo.import_document(document("相同", "published_at: 2026-11-29"))
    assert exc.value.code == "DOCUMENT_CONFLICT"
    assert repo.statistics()["total_versions"] == 3


def test_recovery_after_database_failure_and_unregistered_version(repo, monkeypatch):
    doc_id = repo.import_document(document("第一版"))["document_id"]
    revised = document("第二版", f"document_id: {doc_id}")
    def fail_save(*args):
        raise sqlite3.OperationalError("database failure")
    with monkeypatch.context() as patch:
        patch.setattr(repo, "_save", fail_save)
        with pytest.raises(CorpusError) as exc:
            repo.import_document(revised)
    assert exc.value.code == "STORAGE_ERROR"
    root = repo.archive / doc_id
    orphan, = root.glob(".orphan-v0002-*")
    assert (orphan / "source.md").read_bytes() == revised.raw
    assert repo.get_document(doc_id)["body"] == "第一版"
    # Recreate the process-interruption window after rename and before SQLite commit.
    orphan.rename(root / "v0002")
    assert repo.import_document(revised)["version"] == 2
    assert repo.get_document(doc_id, 2)["body"] == "第二版"
    assert len(list(root.glob(".orphan-v0002-*"))) == 1


@pytest.mark.parametrize("name", ["document.md", "source.md"])
def test_changed_archive_rejected_even_on_duplicate(repo, name):
    parsed = document("原文", "title: 显式标题")
    doc_id = repo.import_document(parsed)["document_id"]
    path = repo.archive / doc_id / "v0001" / name
    path.write_bytes(path.read_bytes().replace("显式标题".encode(), b"tampered"))
    for action in (lambda: repo.get_document(doc_id), lambda: repo.import_document(parsed)):
        with pytest.raises(CorpusError) as exc:
            action()
        assert exc.value.code == "CORPUS_INTEGRITY_ERROR"


def test_audit_is_read_only_and_supports_returning_to_old_hash(repo):
    parsed = document("旧稿", "source: site\nsource_id: '8'")
    doc_id = repo.import_document(parsed)["document_id"]
    revised = document("中间稿", "source: site\nsource_id: '8'")
    repo.import_document(revised)
    assert repo.import_document(parsed)["version"] == 3
    assert repo.get_document(doc_id, 1)["version_hash"] == repo.get_document(doc_id, 3)["version_hash"]
    root = repo.archive / doc_id
    (root / "v0004").mkdir()
    (root / ".tmp-crash").mkdir()
    (root / "v0002" / "source.md").unlink()
    assert repo.audit() == {
        "checked_versions": 3, "corrupt_versions": [{"document_id": doc_id, "version": 2}],
        "unregistered_paths": [f"{doc_id}/.tmp-crash", f"{doc_id}/v0004"],
    }
    assert (root / "v0004").is_dir() and (root / ".tmp-crash").is_dir()


def test_independent_writers_allocate_single_version(repo):
    another = CorpusRepository(repo.sqlite, repo.archive, repo.persona_id, repo.author)
    parsed = document("第一版", "source: site\nsource_id: '7'")
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda writer: writer.import_document(parsed), (repo, another)))
    assert sorted(item["result"] for item in results) == ["created", "duplicate"]
    assert repo.audit() == {"checked_versions": 1, "corrupt_versions": [], "unregistered_paths": []}


def test_enriching_source_rechecks_inherited_url_in_new_scope(repo):
    first = repo.import_document(document("稿一", "source_url: https://example.test/1"))
    repo.import_document(document("稿二", "source: journal\nsource_url: https://example.test/1"))
    with pytest.raises(CorpusError) as exc:
        repo.import_document(document("稿一", f"document_id: {first['document_id']}\nsource: journal"))
    assert exc.value.code == "DOCUMENT_CONFLICT"
    assert repo.audit()["unregistered_paths"] == []
