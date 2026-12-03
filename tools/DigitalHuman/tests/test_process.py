import json
import multiprocessing
import os
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryFile

import pytest
import yaml
from fastapi import Request
from qdrant_client import models

from app.core.resources import Resources
from app.main import create_app

PROJECT = Path(__file__).resolve().parents[1]
START_TIMEOUT = 30


def make_reader_app():
    """Expose the persisted fixtures through a test-only Uvicorn entry point."""
    application = create_app()

    @application.get("/test/read")
    def read(request: Request):
        resources = request.app.state.resources
        with resources.sqlite.transaction() as conn:
            row = conn.execute("SELECT value FROM fixture WHERE id = 1").fetchone()
        point, = resources.vectors.call(
            lambda client: client.retrieve("fixture", [1], with_vectors=True)
        )
        return {"value": row[0], "payload": point.payload, "vector": point.vector}

    return application


def config_for(directory, name, database, vectors):
    config = yaml.safe_load((PROJECT / "config.yaml").read_text(encoding="utf-8"))
    config["storage"]["sqlite_path"] = database
    config["storage"]["corpus_path"] = database + "-corpus"
    config["vector_store"]["path"] = vectors
    path = directory / f"{name}.yaml"
    path.write_text(yaml.safe_dump(config), encoding="utf-8")
    return path


@contextmanager
def server(config_path, *, reader=False):
    entry = (
        ["test_process:make_reader_app", "--factory", "--app-dir", str(PROJECT / "tests")]
        if reader else ["app.main:app"]
    )
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock, TemporaryFile() as log:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", *entry, "--workers", "1", "--fd", str(sock.fileno())],
            cwd=PROJECT, env={**os.environ, "DH_CONFIG": str(config_path)},
            pass_fds=(sock.fileno(),), stdout=log, stderr=subprocess.STDOUT,
        )
        try:
            yield proc, port, log
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=5)


def get_json(port, path):
    conn = HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("GET", path)
        response = conn.getresponse()
        body = response.read()
        assert response.status == 200, body
        return json.loads(body)
    finally:
        conn.close()


def healthy(instance):
    proc, port, log = instance
    deadline = time.monotonic() + START_TIMEOUT
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            log.seek(0)
            pytest.fail(f"Uvicorn exited ({proc.returncode}): {log.read().decode()}")
        try:
            health = get_json(port, "/api/v1/health")
        except ConnectionRefusedError:
            time.sleep(0.05)
            continue
        assert health["status"] == "ok"
        assert health["components"]["sqlite"] == health["components"]["qdrant"] == "ready"
        return
    pytest.fail("Timed out waiting for Uvicorn readiness")


@pytest.mark.parametrize("conflict", ["sqlite", "qdrant"])
def test_conflicting_process_exits_and_can_restart(tmp_path, conflict):
    primary = config_for(tmp_path, "primary", "primary.db", "primary-vectors")
    database = "primary.db" if conflict == "sqlite" else "other.db"
    vectors = "primary-vectors" if conflict == "qdrant" else "other-vectors"
    secondary = config_for(tmp_path, "secondary", database, vectors)
    with server(primary) as first:
        healthy(first)
        with server(secondary) as (contender, _, log):
            assert contender.wait(timeout=START_TIMEOUT) != 0
            log.seek(0)
            failure_log = log.read().decode()
            assert f"{conflict} storage busy" in failure_log.lower()
            assert "Traceback" not in failure_log
            assert str(PROJECT) not in failure_log
        if conflict == "sqlite":
            assert not (tmp_path / vectors).exists()
        healthy(first)
    with server(secondary) as restarted:
        healthy(restarted)


def seed_storage(tmp_path):
    with Resources(tmp_path / "records.db", tmp_path / "vectors") as resources:
        with resources.sqlite.transaction() as conn:
            conn.execute("CREATE TABLE fixture (id INTEGER PRIMARY KEY, value TEXT)")
            conn.execute("INSERT INTO fixture VALUES (1, 'persisted')")
        resources.vectors.call(lambda client: client.create_collection(
            "fixture", vectors_config=models.VectorParams(size=2, distance=models.Distance.DOT)
        ))
        resources.vectors.call(lambda client: client.upsert(
            "fixture", [models.PointStruct(id=1, vector=[0.25, 0.75], payload={"value": "stored"})]
        ))


def test_fresh_server_reads_persisted_data(tmp_path):
    config = config_for(tmp_path, "persisted", "records.db", "vectors")
    writer = multiprocessing.get_context("spawn").Process(target=seed_storage, args=(tmp_path,))
    writer.start()
    try:
        writer.join(timeout=START_TIMEOUT)
        assert writer.exitcode == 0
    finally:
        if writer.is_alive():
            writer.kill()
            writer.join(timeout=5)
        writer.close()

    with server(config, reader=True) as instance:
        healthy(instance)
        assert get_json(instance[1], "/test/read") == {
            "value": "persisted", "payload": {"value": "stored"}, "vector": [0.25, 0.75],
        }


def test_corpus_roundtrip_over_http_across_restart(config_path):
    base = "/api/v1/admin/corpus"
    with server(config_path) as instance:
        healthy(instance)
        port = instance[1]
        path = config_path.parent / "corpus/inbox/原文.md"
        header = "---\nsource: journal\nsource_id: '1'\n---\n"
        results = []
        for body in ("第一稿。\n", "第一稿。\n", "第二稿。\n"):
            path.write_text(header + body, encoding="utf-8")
            connection = HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                connection.request("POST", base + "/import", body=b'{"mode":"scan"}',
                                   headers={"Content-Type": "application/json"})
                response = connection.getresponse()
                assert response.status == 200
                results.append(json.load(response)["items"][0])
            finally:
                connection.close()
        assert [(r["result"], r["version"]) for r in results] == [
            ("created", 1), ("duplicate", 1), ("updated", 2)
        ]
    with server(config_path) as restarted:
        healthy(restarted)
        document = base + "/documents/" + results[0]["document_id"]
        assert get_json(restarted[1], document)["body"] == "第二稿。\n"
        assert get_json(restarted[1], document + "?version=1")["body"] == "第一稿。\n"
