"""Opt-in account smoke test using two public, synthetic strings."""

import math
import os
from pathlib import Path

import pytest

from app.core.config import load_settings
from app.providers.embedding import create_embedding_provider, embed_batch


@pytest.mark.skipif(os.environ.get("DH_LIVE_EMBEDDING") != "1",
                    reason="真实服务测试需要显式启用")
def test_live_embedding_contract(tmp_path):
    config = tmp_path / "config.yaml"
    config.write_bytes((Path(__file__).resolve().parents[1] / "config.yaml").read_bytes())
    settings = load_settings(config)
    assert settings.embedding_configured, "请通过环境变量配置向量服务凭证"
    usage = {}
    vectors = embed_batch(create_embedding_provider(settings), ["早上好", "天气晴朗"], settings, usage)
    assert len(vectors) == 2 and all(len(v) == settings.embedding.dimension for v in vectors)
    assert all(math.isclose(math.hypot(*v), 1, abs_tol=1e-6) for v in vectors)
    assert usage["api_attempts"] >= 1
