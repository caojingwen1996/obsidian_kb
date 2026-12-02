import os
import traceback

import pytest
import yaml

from app.core.config import ConfigurationError, load_settings


def test_paths_resolve_against_config(config_path, monkeypatch):
    monkeypatch.chdir(config_path.parent.parent)
    settings = load_settings(config_path)
    assert settings.sqlite_path == config_path.parent / "data/app.db"
    assert settings.qdrant_path == config_path.parent / "data/qdrant"
    assert not settings.embedding_configured
    assert not settings.llm_configured


def test_process_environment_overrides_dotenv(config_path, monkeypatch):
    config_path.with_name(".env").write_text(
        "SILICONFLOW_API_KEY=fake-value\nDEEPSEEK_API_KEY=fake-value\n", encoding="utf-8"
    )
    assert load_settings(config_path).embedding_configured
    assert not load_settings(config_path).llm_configured
    monkeypatch.setenv("LLM_MODEL", "test-model")
    monkeypatch.setenv("SILICONFLOW_API_KEY", "")
    settings = load_settings(config_path)
    assert settings.llm_configured
    assert not settings.embedding_configured
    assert "DEEPSEEK_API_KEY" not in os.environ
    assert "fake-value" not in repr(settings)


@pytest.mark.parametrize(("section", "field", "value"), [
    ("app", "mode", "hosted"),
    ("app", "single_user", 1),
    ("server", "workers", 2),
    ("server", "workers", True),
    ("server", "host", "0.0.0.0"),
    ("server", "port", "8000"),
    ("server", "docs_enabled", False),
    ("server", "api_prefix", "/api/v2"),
    ("vector_store", "mode", "cloud"),
    ("vector_store", "provider", "other"),
    ("storage", "sqlite_path", " "),
    ("llm", "api_key", "sensitive-test-marker"),
])
def test_invalid_settings_fail_safely(config_path, section, field, value):
    config = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    config[section][field] = value
    config_path.write_text(yaml.safe_dump(config), encoding="utf-8")
    with pytest.raises(ConfigurationError) as exc:
        load_settings(config_path)
    assert "sensitive-test-marker" not in "".join(traceback.format_exception(exc.value))


def test_malformed_yaml_redacts_parser_context(config_path):
    config_path.write_text("[sensitive-test-marker", encoding="utf-8")
    with pytest.raises(ConfigurationError) as exc:
        load_settings(config_path)
    assert "sensitive-test-marker" not in "".join(traceback.format_exception(exc.value))
