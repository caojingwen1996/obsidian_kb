from pathlib import Path

import pytest


@pytest.fixture
def config_path(tmp_path, monkeypatch):
    for key in ("SILICONFLOW_API_KEY", "DEEPSEEK_API_KEY", "LLM_MODEL"):
        monkeypatch.delenv(key, raising=False)
    path = tmp_path / "config.yaml"
    path.write_bytes((Path(__file__).resolve().parents[1] / "config.yaml").read_bytes())
    return path
