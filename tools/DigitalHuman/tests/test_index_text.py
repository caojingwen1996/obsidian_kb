import hashlib

import pytest
import yaml

from app.core.config import ConfigurationError, load_settings
from app.modules.index_text import make_chunks, semantic_config


def test_spans_cover_original_and_ids_are_stable(config_path):
    settings = load_settings(config_path)
    body = "开头🙂\n\n" + "一段原文。\n" * 405 + "结束"
    doc = dict(persona_id="a", document_id="doc", version=1, version_hash="v",
               body=body, title="文章", doc_type="article")
    chunks = make_chunks(doc, "IDX-001", settings)
    assert chunks == make_chunks(doc, "IDX-001", settings)
    assert len(chunks) > 1
    covered = set()
    for i, chunk in enumerate(chunks):
        start, end = chunk["start_offset"], chunk["end_offset"]
        assert chunk["chunk_no"] == i and 0 < end-start <= settings.chunking.max_chars
        piece = body[start:end]
        assert chunk["input_text"] == f"标题：文章\n\n{piece}"
        assert chunk["content_hash"] == hashlib.sha256(piece.encode()).hexdigest()
        covered.update(range(start, end))
    assert all(i in covered for i, ch in enumerate(body) if ch.strip())
    other = make_chunks(doc, "IDX-002", settings)
    assert chunks[0]["chunk_id"] == other[0]["chunk_id"]
    assert chunks[0]["point_id"] != other[0]["point_id"]


def test_fingerprints_include_only_semantic_options(config_path):
    config = yaml.safe_load(config_path.read_text())
    original = semantic_config(load_settings(config_path))
    config["embedding"]["batch_size"] = 1
    config_path.write_text(yaml.safe_dump(config))
    assert semantic_config(load_settings(config_path)) == original
    config["embedding"]["model_revision"] = "second"
    config_path.write_text(yaml.safe_dump(config))
    revised = semantic_config(load_settings(config_path))
    assert revised["config_fingerprint"] != original["config_fingerprint"]
    assert revised["embedding_fingerprint"] != original["embedding_fingerprint"]
    assert revised["chunker_fingerprint"] == original["chunker_fingerprint"]


def test_reject_overlapping_whole_window(config_path):
    config = yaml.safe_load(config_path.read_text())
    config.setdefault("chunking", {})["overlap_chars"] = 800
    config_path.write_text(yaml.safe_dump(config))
    with pytest.raises(ConfigurationError):
        load_settings(config_path)
