import http.client
import json
import math
import random
import re
import time
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from threading import Event
from urllib.parse import urlsplit

from app.core.config import Settings
from app.modules.corpus_text import CorpusError
from app.providers.models import EmbeddingProvider


def _validate(vectors, count: int, dimension: int) -> list[list[float]]:
    if not isinstance(vectors, list) or len(vectors) != count:
        raise CorpusError("EMBEDDING_RESPONSE_INVALID")
    result = []
    for vector in vectors:
        if (not isinstance(vector, list) or len(vector) != dimension or
                any(type(x) not in (int, float) for x in vector)):
            raise CorpusError("EMBEDDING_RESPONSE_INVALID")
        try:
            norm = math.hypot(*vector)
            if not math.isfinite(norm) or norm <= 1e-12 or not all(map(math.isfinite, vector)):
                raise CorpusError("EMBEDDING_RESPONSE_INVALID")
        except OverflowError:
            raise CorpusError("EMBEDDING_RESPONSE_INVALID") from None
        result.append([x / norm for x in vector])
    return result


def _add(usage: dict, key: str, amount: int = 1):
    usage[key] = (usage.get(key) or 0) + amount


def _retry_after(value: str | None) -> float:
    if not value:
        return 0
    try:
        seconds = float(value)
    except ValueError:
        try:
            seconds = (parsedate_to_datetime(value) - datetime.now(UTC)).total_seconds()
        except (ValueError, TypeError, OverflowError):
            return 0
    return max(0, seconds)


class SiliconFlowEmbedding:
    def __init__(self, settings: Settings):
        self.settings = settings

    def _post(self, texts: list[str]) -> tuple[int, dict, bytes]:
        cfg = self.settings.embedding
        url = urlsplit(str(cfg.base_url))
        connection = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
        conn = connection(url.hostname, url.port, timeout=cfg.timeout_seconds)
        try:
            payload = {"model": cfg.model, "input": texts, "encoding_format": cfg.encoding_format}
            conn.request("POST", url.path.rstrip("/") + "/embeddings", body=json.dumps(payload).encode(),
                         headers={"Content-Type": "application/json",
                                  "Authorization": "Bearer " + self.settings.embedding_key.get_secret_value()})
            response = conn.getresponse()
            return (response.status, {k.lower(): v for k, v in response.getheaders()},
                    response.read() if response.status == 200 else response.read(8192))
        finally:
            conn.close()

    def _evaluate(self, body: bytes, count: int, usage: dict):
        try:
            data = json.loads(body)
            model = data.get("model")
            if model is not None and model != self.settings.embedding.model:
                raise ValueError
            if model is not None:
                usage["response_model"] = model
            rows = data["data"]
            if not isinstance(rows, list) or len(rows) != count:
                raise ValueError
            indices = [item["index"] for item in rows]
            if any(type(i) is not int for i in indices) or sorted(indices) != list(range(count)):
                raise ValueError
            items = sorted(rows, key=lambda item: item["index"])
            reported = data.get("usage") or {}
            tokens = reported.get("prompt_tokens", reported.get("total_tokens"))
            if type(tokens) is int and tokens >= 0:
                _add(usage, "reported_input_tokens", tokens)
                _add(usage, "unreported_attempts", -1)
            return _validate([item["embedding"] for item in items], count, self.settings.embedding.dimension)
        except (ValueError, TypeError, KeyError, AttributeError):
            raise CorpusError("EMBEDDING_RESPONSE_INVALID") from None

    def embed_with_usage(self, texts: list[str], usage: dict, stop_event: Event | None = None) -> list[list[float]]:
        cfg = self.settings.embedding
        for attempt in range(cfg.max_retries + 1):
            if stop_event is not None and stop_event.is_set():
                raise CorpusError("TASK_INTERRUPTED", retryable=True)
            _add(usage, "api_attempts")
            _add(usage, "unreported_attempts")
            headers = {}
            try:
                status, headers, body = self._post(texts)
            except TimeoutError:
                status = 408
            except (OSError, http.client.HTTPException):
                status = 503
            request_id = headers.get("x-request-id", "")
            if re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", request_id):
                usage["last_request_id"] = request_id
            if status == 200:
                return self._evaluate(body, len(texts), usage)
            if status in (400, 422):
                size_error = re.search(
                    rb"context[_ ]length|input.{0,50}too (?:long|large)|"
                    rb"(?:maximum|limit|exceed|less than).{0,80}tokens?|"
                    rb"tokens?.{0,80}(?:exceed|limit)|batch.{0,40}too large", body, re.I)
                raise CorpusError("EMBEDDING_INPUT_TOO_LONG" if size_error else "EMBEDDING_SERVICE_ERROR")
            if status in (401, 403):
                raise CorpusError("EMBEDDING_AUTH_ERROR")
            code = {429: "EMBEDDING_RATE_LIMIT", 408: "EMBEDDING_TIMEOUT"}.get(status, "EMBEDDING_SERVICE_ERROR")
            transient = status in (408, 429) or 500 <= status < 600
            delay = _retry_after(headers.get("retry-after"))
            if not transient or attempt == cfg.max_retries or delay > cfg.retry_max_wait_seconds:
                raise CorpusError(code, retryable=transient)
            backoff = min(cfg.retry_max_wait_seconds, cfg.retry_base_seconds * 2 ** attempt)
            wait = max(delay, random.uniform(backoff / 2, backoff))
            if stop_event is None:
                time.sleep(wait)
            elif stop_event.wait(wait):
                raise CorpusError("TASK_INTERRUPTED", retryable=True)
        raise RuntimeError("Invalid retry configuration")

    def embed(self, texts: list[str]) -> list[list[float]]:
        return embed_batch(self, texts, self.settings, {})


def create_embedding_provider(settings: Settings) -> SiliconFlowEmbedding | None:
    return SiliconFlowEmbedding(settings) if settings.embedding_configured else None


def embed_batch(provider: EmbeddingProvider | None, texts: list[str], settings: Settings,
                usage: dict, *, stop_event: Event | None = None) -> list[list[float]]:
    if stop_event is not None and stop_event.is_set():
        raise CorpusError("TASK_INTERRUPTED", retryable=True)
    if provider is None:
        raise CorpusError("EMBEDDING_NOT_CONFIGURED")
    if not texts or len(texts) > settings.embedding.batch_size or any(not t.strip() for t in texts):
        raise CorpusError("INVALID_INDEX_REQUEST")
    if isinstance(provider, SiliconFlowEmbedding):
        return provider.embed_with_usage(texts, usage, stop_event)
    _add(usage, "api_attempts")
    _add(usage, "unreported_attempts")
    try:
        vectors = provider.embed(texts)
    except CorpusError:
        raise
    except TimeoutError:
        raise CorpusError("EMBEDDING_TIMEOUT", retryable=True) from None
    except Exception:
        raise CorpusError("EMBEDDING_SERVICE_ERROR") from None
    return _validate(vectors, len(texts), settings.embedding.dimension)
