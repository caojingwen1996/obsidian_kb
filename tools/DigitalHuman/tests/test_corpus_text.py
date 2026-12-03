from hashlib import sha256

import pytest

from app.modules import corpus_text as corpus


def parse(text, filename="语料.md"):
    return corpus.parse_document(text.encode(), filename, "作者", ("别名",))


def test_parse_preserves_evidence_and_only_explicit_fields():
    body = "\n  > 原话\n\n公式 x = 1.2　元🙂\n---\n末句  "
    header = ("---\nauthor: 别名\ntype: article\nsource_id: ''\nid: 17\n"
              "published_at: 2026-11-23T00:08:09+08:00\nexpected_version: 2\n---\n")
    parsed = parse("\ufeff" + (header + body).replace("\n", "\r\n"), "语料.MD")
    assert parsed.raw.startswith(b"\xef\xbb\xbf---\r\n") and parsed.body == body
    assert parsed.metadata == {
        "author": "作者", "doc_type": "article", "source_id": None,
        "published_at": "2026-11-23T00:08:09+08:00", "expected_version": 2,
    }
    assert parse("原文\r第二行\n---\n", "语料.TxT").body == "原文\n第二行\n---\n"
    assert parse("纯正文").metadata == {}


@pytest.mark.parametrize(("text", "code"), [
    ("---\ntitle: a\ntitle: b\n---\n正文", "INVALID_METADATA"),
    ("---\ntitle: [错误]\n---\n正文", "INVALID_METADATA"),
    ("---\nauthor: 其他\n---\n正文", "AUTHOR_MISMATCH"),
    ("---\ntype: article\ndoc_type: reply\n---\n正文", "INVALID_METADATA"),
    ("---\nsource_id: 123\n---\n正文", "INVALID_METADATA"),
    ("---\npublished_at: 2026-02-31\n---\n正文", "INVALID_METADATA"),
    ("---\ncollected_at: 2026-01-01T12:03:00\n---\n正文", "INVALID_METADATA"),
    ("---\nexpected_version: true\n---\n正文", "INVALID_METADATA"),
    ("---\nsource: x\n", "INVALID_METADATA"),
    ("---\n---\n  \n", "EMPTY_BODY"),
    ("hello\0", "INVALID_ENCODING"),
])
def test_invalid_input_has_specific_error(text, code):
    with pytest.raises(corpus.CorpusError) as exc:
        parse(text)
    assert (exc.value.code, exc.value.status, exc.value.retryable) == (code, 422, False)


def test_url_key_changes_only_scheme_host_default_port():
    assert corpus.url_key(None) is None
    assert corpus.url_key("HTTP://EXAMPLE.COM:80/a/%2f?q=&x=2#") == "http://example.com/a/%2f?q=&x=2#"
    assert corpus.url_key("HTTP://[FE80::1%25En0]") == "http://[fe80::1%25En0]"
    assert corpus.url_key("https://[::1]:444/?") == "https://[::1]:444/?"
    with pytest.raises(corpus.CorpusError):
        corpus.url_key("http://example.com:65536/")


def test_archive_roundtrip_offsets_immutability_and_corruption(tmp_path):
    parsed = parse("\ufeff第一段。\r\n👩🏽‍💻指出，价格 42。\r\n")
    metadata = {"title": "证据", "source": "第一行\x85第二行", "version": 1}
    raw, normalized = corpus.write_archive(tmp_path, "DOC-example", 1, parsed, metadata)
    hashes = [sha256(value).hexdigest() for value in (parsed.raw, parsed.body.encode())]
    assert (tmp_path / raw).read_bytes() == parsed.raw
    body = corpus.read_archive(tmp_path, raw, normalized, *hashes, metadata)
    assert body == parsed.body and body[5:9] == "👩🏽‍💻"
    with pytest.raises(corpus.CorpusError, match="完整性"):
        corpus.write_archive(tmp_path, "DOC-example", 1, parse("修改"), metadata)
    normalized_file = tmp_path / normalized
    data = normalized_file.read_bytes()
    normalized_file.write_bytes(data.replace("证据".encode(), "伪造".encode()))
    with pytest.raises(corpus.CorpusError, match="完整性"):
        corpus.read_archive(tmp_path, raw, normalized, *hashes, metadata)
    normalized_file.write_bytes(data)
    (tmp_path / raw).write_bytes(b"bad")
    with pytest.raises(corpus.CorpusError, match="完整性"):
        corpus.read_archive(tmp_path, raw, normalized, *hashes)


def test_archive_rejects_symlinks_and_cleans_staging_on_error(tmp_path, monkeypatch):
    archive = tmp_path / "documents"
    archive.mkdir()
    (archive / "DOC-link").symlink_to(tmp_path, target_is_directory=True)
    with pytest.raises(corpus.CorpusError):
        corpus.write_archive(archive, "DOC-link", 1, parse("正文"), {})
    assert not (tmp_path / "v0001").exists()

    def fail(*args):
        raise OSError("mock")

    monkeypatch.setattr(corpus, "_decode_archive", fail)
    with pytest.raises(corpus.CorpusError, match="存储"):
        corpus.write_archive(archive, "DOC-1", 1, parse("正文"), {})
    assert list((archive / "DOC-1").iterdir()) == []
