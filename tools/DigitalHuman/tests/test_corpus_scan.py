import os

import pytest

from app.modules.corpus_scan import scan_documents
from app.modules.corpus_text import CorpusError, url_key
from app.repositories.corpus import CorpusRepository, ImportPreview
from app.repositories.sqlite import SQLiteStore


class Recorder:
    def __init__(self):
        self.imports = []

    def preview_import(self, parsed):
        meta = parsed.metadata
        return ImportPreview(meta.get("document_id"), meta.get("source", "site"),
                             meta.get("doc_type", "post"), meta.get("source_id"),
                             url_key(meta.get("source_url")), parsed.body)

    def import_document(self, parsed, expected_version=None):
        self.imports.append((parsed.filename, parsed.body, expected_version))
        return {"result": "created"}


def scan(inbox, repo=None, path=".", recursive=True, max_files=10, max_bytes=1024):
    return scan_documents(repo or Recorder(), inbox, path, recursive, max_files,
                          max_bytes, "test", ())


@pytest.mark.parametrize("relative", ["../outside", "a/../b", "/tmp", "C:\\file", "x\x00y"])
def test_rejects_invalid_relative_path(tmp_path, relative):
    with pytest.raises(CorpusError) as exc:
        scan(tmp_path, path=relative)
    assert exc.value.code == "PATH_NOT_ALLOWED"


def test_scan_stays_inside_inbox_and_skips_other_formats(tmp_path):
    inbox = tmp_path / "inbox"
    inbox.mkdir()
    external = tmp_path / "holdout"
    external.mkdir()
    outside_file = external / "hidden.txt"
    outside_file.write_text("holdout")
    (inbox / "outside").symlink_to(external, target_is_directory=True)
    (inbox / "link.Md").symlink_to(outside_file)
    (inbox / "big.txt").write_text("123456")
    os.mkfifo(inbox / "pipe.md")
    (inbox / "ignore.pdf").write_text("pdf")
    (inbox / "good.TxT").write_text("abcde")
    nested = inbox / "sub"
    nested.mkdir()
    (nested / "good.md").write_text("x")
    results = scan(inbox, max_bytes=5)["items"]
    assert [item["file_name"] for item in results] == [
        "big.txt", "good.TxT", "link.Md", "pipe.md", "sub/good.md",
    ]
    assert [item.get("error", {}).get("code") for item in results] == [
        "FILE_TOO_LARGE", None, "PATH_NOT_ALLOWED", "PATH_NOT_ALLOWED", None,
    ]
    assert scan(inbox, recursive=False)["summary"]["total"] == 4
    assert scan(inbox, path="sub")["items"][0]["file_name"] == "sub/good.md"
    with pytest.raises(CorpusError) as exc:
        scan(inbox, path="outside")
    assert exc.value.code == "PATH_NOT_ALLOWED"


def test_exceeding_batch_limit_writes_nothing(tmp_path):
    for name in ("a.md", "b.txt"):
        (tmp_path / name).write_text("ok")
    repo = Recorder()
    with pytest.raises(CorpusError) as exc:
        scan(tmp_path, repo, max_files=1)
    assert exc.value.code == "IMPORT_LIMIT_EXCEEDED"
    assert repo.imports == []


def test_files_changed_since_preflight_fail_independently(tmp_path):
    class ChangingRepo(Recorder):
        def preview_import(self, parsed):
            if parsed.filename == "b.txt":
                (tmp_path / "a.md").write_text("different")
            return super().preview_import(parsed)

    repo = ChangingRepo()
    (tmp_path / "a.md").write_text("original")
    (tmp_path / "b.txt").write_text("ok")
    assert [i["result"] for i in scan(tmp_path, repo)["items"]] == ["conflict", "created"]
    assert repo.imports == [("b.txt", "ok", None)]


def test_alias_chain_and_inherited_scope_block_all_drafts(tmp_path):
    repo = Recorder()
    docs = {
        "a.md": "document_id: DOC-test\nsource_id: '7'",
        "b.md": "source: site\ndoc_type: post\nsource_id: '7'\nsource_url: HTTPS://EXAMPLE.org:443/?q=a",
        "c.md": "source: site\ndoc_type: post\nsource_url: https://example.org/?q=a",
    }
    for filename, meta in docs.items():
        (tmp_path / filename).write_text(f"---\n{meta}\n---\n{filename}")
    for _ in range(2):
        result = scan(tmp_path, repo)
        assert result["summary"]["conflict"] == 3
    assert repo.imports == []


def test_expected_version_reaches_repository(tmp_path):
    repo = Recorder()
    (tmp_path / "a.md").write_text("---\nexpected_version: 2\n---\ntext")
    scan(tmp_path, repo)
    assert repo.imports == [("a.md", "text", 2)]


@pytest.fixture
def real_repo(tmp_path):
    store = SQLiteStore(tmp_path / "test.db")
    store.open()
    try:
        repo = CorpusRepository(store, tmp_path / "archive", "persona", "test")
        repo.initialize()
        yield repo
    finally:
        store.close()


def test_equal_drafts_with_different_raw_bytes_share_one_version(tmp_path, real_repo):
    inbox = tmp_path / "inbox"
    inbox.mkdir()
    raw = "---\nsource: site\nsource_id: '1'\n---\n同一篇\n"
    (inbox / "a.md").write_bytes(raw.encode())
    (inbox / "b.md").write_bytes(raw.replace("\n", "\r\n").encode("utf-8-sig"))
    assert [i["result"] for i in scan(inbox, real_repo)["items"]] == ["created", "duplicate"]
    assert [i["result"] for i in scan(inbox, real_repo)["items"]] == ["duplicate", "duplicate"]
    assert real_repo.statistics()["total_versions"] == 1


def test_explicit_and_inherited_evidence_match_in_one_scan(tmp_path, real_repo):
    inbox = tmp_path / "inbox"
    inbox.mkdir()
    header = "---\nsource: site\nsource_id: '1'\ntitle: 标题\npublished_at: 2026-01-12\n---\n"
    full = inbox / "full.md"
    full.write_text(header + "正文", encoding="utf-8")
    doc_id = scan(inbox, real_repo)["items"][0]["document_id"]
    sparse = inbox / "sparse.md"
    sparse.write_text(f"---\ndocument_id: {doc_id}\n---\n正文", encoding="utf-8")
    assert scan(inbox, real_repo)["summary"]["duplicate"] == 2
    assert real_repo.statistics()["total_versions"] == 1

    full.write_text(header + "修订", encoding="utf-8")
    assert scan(inbox, real_repo)["summary"]["conflict"] == 2
    assert real_repo.statistics()["total_versions"] == 1

    sparse.write_text(f"---\ndocument_id: {doc_id}\n---\n修订", encoding="utf-8")
    assert [i["result"] for i in scan(inbox, real_repo)["items"]] == ["updated", "duplicate"]
    assert real_repo.statistics()["total_versions"] == 2
