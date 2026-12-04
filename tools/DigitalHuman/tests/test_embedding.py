import pytest

from app.core.config import load_settings
from app.modules.corpus_text import CorpusError
from app.providers.embedding import create_embedding_provider, embed_batch


def test_provider_unconfigured(config_path):
    assert create_embedding_provider(load_settings(config_path)) is None


@pytest.mark.parametrize("bad", [[], [[0.0]*1024], [[float("nan")]*1024], [[1.0]], [[True]*1024]])
def test_injected_provider_response_checked(config_path, bad):
    class Invalid:
        def embed(self, texts):
            return bad

    with pytest.raises(CorpusError) as exc:
        embed_batch(Invalid(), ["中文"], load_settings(config_path), {})
    assert exc.value.code == "EMBEDDING_RESPONSE_INVALID"


def test_wire_response_indices_usage_and_retry(config_path, monkeypatch):
    monkeypatch.setenv("SILICONFLOW_API_KEY", "offline-marker")
    settings = load_settings(config_path)
    provider = create_embedding_provider(settings)
    calls = []

    def post(texts):
        calls.append(texts)
        if len(calls) == 1:
            return 429, {"retry-after": "0"}, b""
        import json
        data = [{"index": i, "embedding": [i*3, 4]+[0]*1022} for i in (1, 0)]
        return 200, {}, json.dumps(dict(data=data, usage={"prompt_tokens": 7})).encode()

    monkeypatch.setattr(provider, "_post", post)
    usage = {}
    result = embed_batch(provider, ["甲", "乙"], settings, usage)
    assert [v[:2] for v in result] == [[0, 1], [0.6, 0.8]]
    assert usage["api_attempts"] == 2 and usage["unreported_attempts"] == 1
    assert usage["reported_input_tokens"] == 7


@pytest.mark.parametrize("updates", [
    {"model": "different"},
    {"data": [{"index": 0, "embedding": [1]*1024}, {"index": 0, "embedding": [1]*1024}]},
    {"data": [{"index": False, "embedding": [1]*1024}, {"index": 1, "embedding": [1]*1024}]},
    {"data": []},
])
def test_reject_incompatible_response(config_path, monkeypatch, updates):
    import json
    monkeypatch.setenv("SILICONFLOW_API_KEY", "offline-marker")
    settings = load_settings(config_path)
    provider = create_embedding_provider(settings)
    payload = {"data": [{"index": i, "embedding": [1]*1024} for i in (0, 1)], **updates}
    monkeypatch.setattr(provider, "_post", lambda _: (200, {}, json.dumps(payload).encode()))
    usage = {}
    with pytest.raises(CorpusError) as exc:
        embed_batch(provider, ["一", "二"], settings, usage)
    assert exc.value.code == "EMBEDDING_RESPONSE_INVALID"
    assert usage["api_attempts"] == 1


@pytest.mark.parametrize(("status", "code", "retryable"), [
    (401, "EMBEDDING_AUTH_ERROR", False), (429, "EMBEDDING_RATE_LIMIT", True),
    (422, "EMBEDDING_SERVICE_ERROR", False), (402, "EMBEDDING_SERVICE_ERROR", False),
])
def test_fatal_or_long_retry_after_returns_immediately(config_path, monkeypatch, status, code, retryable):
    monkeypatch.setenv("SILICONFLOW_API_KEY", "offline-marker")
    settings = load_settings(config_path)
    provider = create_embedding_provider(settings)
    monkeypatch.setattr(provider, "_post", lambda _: (status, {"retry-after": "1000"}, b""))
    usage = {}
    with pytest.raises(CorpusError) as exc:
        embed_batch(provider, ["一"], settings, usage)
    assert exc.value.code == code and exc.value.retryable == retryable
    assert usage["api_attempts"] == 1


def test_transport_contract_and_usage(config_path, monkeypatch):
    import json
    from app.providers import embedding

    monkeypatch.setenv("SILICONFLOW_API_KEY", "offline-marker")
    settings = load_settings(config_path)
    closed = []

    class Connection:
        def __init__(self, host, port, timeout):
            assert (host, timeout) == ("api.siliconflow.cn", 60)

        def request(self, method, path, body, headers):
            assert (method, path) == ("POST", "/v1/embeddings")
            assert headers["Authorization"] == "Bearer offline-marker"
            assert json.loads(body) == dict(model=settings.embedding.model, input=["一"], encoding_format="float")

        def getresponse(self):
            return self

        status = 200

        def getheaders(self):
            return [("X-Request-ID", "req-abc")]

        def read(self):
            return json.dumps({"model": settings.embedding.model,
                               "data": [{"index": 0, "embedding": [1]*1024}]}).encode()

        def close(self):
            closed.append(True)

    monkeypatch.setattr(embedding.http.client, "HTTPSConnection", Connection)
    usage = {}
    result = embed_batch(create_embedding_provider(settings), ["一"], settings, usage)
    assert len(result) == 1 and closed == [True]
    assert usage["last_request_id"] == "req-abc"
    assert usage["response_model"] == settings.embedding.model

@pytest.mark.parametrize(("body", "code"), [
    (b'{"error":{"code":"context_length_exceeded"}}', "EMBEDDING_INPUT_TOO_LONG"),
    (b'{"message":"Input must have less than 8192 tokens"}', "EMBEDDING_INPUT_TOO_LONG"),
    (b'{"error":{"message":"Invalid encoding_format"}}', "EMBEDDING_SERVICE_ERROR"),
])
def test_server_input_error_classification(config_path, monkeypatch, body, code):
    monkeypatch.setenv("SILICONFLOW_API_KEY", "offline-marker")
    settings = load_settings(config_path)
    provider = create_embedding_provider(settings)
    monkeypatch.setattr(provider, "_post", lambda _: (400, {}, body))
    with pytest.raises(CorpusError) as exc:
        embed_batch(provider, ["一"], settings, {})
    assert exc.value.code == code


def test_timeout_retry_limit(config_path, monkeypatch):
    monkeypatch.setenv("SILICONFLOW_API_KEY", "offline-marker")
    settings = load_settings(config_path)
    provider = create_embedding_provider(settings)
    sleeps = []

    def timeout(_):
        raise TimeoutError()

    monkeypatch.setattr(provider, "_post", timeout)
    monkeypatch.setattr("app.providers.embedding.time.sleep", sleeps.append)
    usage = {}
    with pytest.raises(CorpusError) as exc:
        embed_batch(provider, ["一"], settings, usage)
    assert exc.value.code == "EMBEDDING_TIMEOUT" and exc.value.retryable
    assert usage["api_attempts"] == settings.embedding.max_retries + 1 == usage["unreported_attempts"]
    assert len(sleeps) == settings.embedding.max_retries
    assert max(sleeps) <= settings.embedding.retry_max_wait_seconds


def test_disallow_cleartext_remote_api(config_path):
    import yaml
    from app.core.config import ConfigurationError

    config = yaml.safe_load(config_path.read_text())
    config["embedding"]["base_url"] = "http://example.test/v1"
    config_path.write_text(yaml.safe_dump(config))
    with pytest.raises(ConfigurationError):
        load_settings(config_path)
    for local in ("http://127.0.0.1:8123/v1", "http://[::1]/v1"):
        config["embedding"]["base_url"] = local
        config_path.write_text(yaml.safe_dump(config))
        load_settings(config_path)


def test_shutdown_cancels_backoff_before_paid_retry(config_path, monkeypatch):
    from threading import Event

    monkeypatch.setenv("SILICONFLOW_API_KEY", "offline-marker")
    settings = load_settings(config_path)
    provider = create_embedding_provider(settings)
    stop = Event()
    attempts = []

    def interrupted(texts):
        attempts.append(texts)
        stop.set()
        return 429, {"retry-after": "20"}, b""

    monkeypatch.setattr(provider, "_post", interrupted)
    usage = {}
    with pytest.raises(CorpusError) as exc:
        embed_batch(provider, ["停机中"], settings, usage, stop_event=stop)
    assert exc.value.code == "TASK_INTERRUPTED"
    assert len(attempts) == usage["api_attempts"] == 1
