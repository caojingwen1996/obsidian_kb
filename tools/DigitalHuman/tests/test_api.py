import logging
import re
import socket
from unittest.mock import Mock

import pytest
from fastapi import Depends
from fastapi.testclient import TestClient

from app.main import create_app, get_providers
from app.providers.models import ModelProviders


def test_first_start_and_offline_docs(config_path, monkeypatch):
    connect = socket.socket.connect

    def forbid_network(sock, address):
        if sock.family in (socket.AF_INET, socket.AF_INET6):
            pytest.fail("离线服务尝试连接网络")
        return connect(sock, address)

    monkeypatch.setattr(socket.socket, "connect", forbid_network)
    models = ModelProviders(embedding=Mock(), llm=Mock())
    with TestClient(create_app(config_path, providers=models)) as client:
        response = client.get("/api/v1/health")
        assert response.status_code == 200
        body = response.json()
        assert response.headers["x-request-id"] == body["request_id"]
        assert body["status"] == "ok"
        assert body["components"] == dict(sqlite="ready", qdrant="ready", corpus="ready",
                                          index="not_built", llm="unconfigured",
                                          embedding="unconfigured")
        page = client.get("/docs").text
        for resource in re.findall(r'(?:href|src)="([^"]+)"', page):
            assert resource.startswith("/")
            assert client.get(resource).status_code == 200
        paths = client.get("/openapi.json").json()["paths"]
        assert "/api/v1/health" in paths
        assert "/api/v1/admin/corpus/import" in paths
        assert "503" in paths["/api/v1/health"]["get"]["responses"]
        assert not models.embedding.mock_calls and not models.llm.mock_calls


def test_provider_injection_and_safe_errors(config_path, caplog):
    embed, llm = Mock(), Mock()
    embed.embed.return_value = [[0.1]]
    llm.generate.return_value = "ok"
    app = create_app(config_path, providers=ModelProviders(embedding=embed, llm=llm))

    @app.get("/test/{n}")
    def invoke(n: int, providers: ModelProviders = Depends(get_providers)):
        if n == 0:
            raise RuntimeError("private-message-do-not-log")
        return [providers.embedding.embed(["abc"]), providers.llm.generate([], {})]

    with TestClient(app) as client, caplog.at_level(logging.INFO, logger="digitalhuman"):
        assert client.get("/test/1").json() == [[[0.1]], "ok"]
        embed.embed.assert_called_once_with(["abc"])
        llm.generate.assert_called_once_with([], {})
        for url, status in [("/test/nan", 422), ("/test/0", 500), ("/unknown", 404)]:
            response = client.get(url)
            assert response.status_code == status
            body = response.json()
            assert body["request_id"] == response.headers["x-request-id"]
            assert {"message", "code", "retryable"} == body["error"].keys()
            assert "private-message" not in response.text
        assert "private-message" not in caplog.text


def test_corrupt_sqlite_reports_degradation(config_path):
    db = config_path.parent / "data/app.db"
    db.parent.mkdir()
    damaged = b"not a SQLite database"
    db.write_bytes(damaged)
    with TestClient(create_app(config_path)) as client:
        response = client.get("/api/v1/health")
        assert response.status_code == 503
        body = response.json()
        assert body["status"] == "degraded"
        assert body["components"]["sqlite"] == "unavailable"
        assert body["components"]["index"] == "unknown"
        assert body["error"]["code"] == "STORAGE_UNAVAILABLE"
        assert str(config_path.parent) not in response.text
        assert db.read_bytes() == damaged


def test_runtime_metadata_loss_returns_503(config_path):
    with TestClient(create_app(config_path)) as client:
        assert client.get("/api/v1/health").status_code == 200
        metadata = config_path.parent / "data/qdrant/meta.json"
        metadata.rename(metadata.with_suffix(".saved"))
        response = client.get("/api/v1/health")
        assert response.status_code == 503
        assert response.json()["components"]["qdrant"] == "unavailable"
        assert not metadata.exists()
