import sqlite3
import time
from threading import Event

from fastapi.testclient import TestClient

from app.main import create_app
from app.providers.models import ModelProviders


ADMIN = "/api/v1/admin"


class Embedding:
    def __init__(self):
        self.calls = []

    def embed(self, texts):
        self.calls.append(list(texts))
        return [[1.0] + [0.0] * 1023 for _ in texts]


def import_one(client, config_path, body="第一段原文。"):
    file = config_path.parent / "corpus/inbox/test.md"
    file.write_text("---\nsource: manual\nsource_id: one\ntitle: 示例\n---\n" + body, encoding="utf-8")
    response = client.post(f"{ADMIN}/corpus/import", json={})
    return response.json()["items"][0]["document_id"]


def finish(client, submission):
    assert submission.status_code == 202, submission.text
    value = submission.json()
    assert value["status"] == "pending"
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        response = client.get(value["status_url"])
        assert response.status_code == 200, response.text
        task = response.json()
        if task["status"] not in {"pending", "running"}:
            return task
        time.sleep(.02)
    raise AssertionError("未收到任务终态")


def test_index_build_through_management_api(config_path):
    model = Embedding()
    application = create_app(config_path, ModelProviders(embedding=model))
    with TestClient(application) as client:
        assert client.get(f"{ADMIN}/index/status").json()["status"] == "not_initialized"
        doc = import_one(client, config_path)
        build = f"{ADMIN}/index/build"
        task = finish(client, client.post(build, json={"document_ids": [doc, doc]}))
        assert task["status"] == "succeeded", task
        assert task["progress"]["published"] == 1
        active = client.get(f"{ADMIN}/index/status").json()
        assert active["coverage"]["current_documents"] == 1
        assert active["last_task_id"] == task["task_id"]
        assert client.get("/api/v1/health").json()["components"]["index"] == "ready"
        assert client.get(f"{ADMIN}/corpus/documents/{doc}").json()["published_document_version"] == 1
        skipped = finish(client, client.post(build, json={}))
        assert skipped["progress"]["skipped"] == 1
        assert len(model.calls) == 1
        assert client.post(build, json={"mode": "rebuild", "document_ids": [doc]}).status_code == 422
        assert client.post(build, json={"expected_index_version": "stale"}).status_code == 409
        assert client.post(build, json={"document_ids": []}).status_code == 422
        assert client.post(build, json={"document_ids": ["absent"]}).status_code == 404
        assert client.post(f"{ADMIN}/tasks/{task['task_id']}/retry").status_code == 409
        rebuilt = finish(client, client.post(build, json={"mode": "rebuild"}))
        assert rebuilt["status"] == "succeeded", rebuilt
        assert rebuilt["result"]["index_version"] != active["index_version"]
    with TestClient(create_app(config_path)) as restarted:
        assert restarted.get(f"{ADMIN}/index/status").json()["coverage"]["published_documents"] == 1
        assert restarted.get(f"{ADMIN}/tasks/{task['task_id']}").json()["status"] == "succeeded"


def test_pending_recovered_without_call_and_explicit_retry(config_path):
    started, release = Event(), Event()

    class Blocking(Embedding):
        def embed(self, texts):
            started.set()
            assert release.wait(5)
            return super().embed(texts)

    with TestClient(create_app(config_path, ModelProviders(embedding=Blocking()))) as client:
        import_one(client, config_path)
        submission = client.post(f"{ADMIN}/index/build", json={})
        try:
            assert started.wait(3)
            conflict = client.post(f"{ADMIN}/index/build", json={})
            assert conflict.status_code == 409
            assert conflict.json()["error"]["code"] == "INDEX_TASK_CONFLICT"
        finally:
            release.set()
        done = finish(client, submission)
    task_id = done["task_id"]
    with sqlite3.connect(config_path.parent / "data/app.db") as db:
        db.execute("UPDATE tasks SET status='running' WHERE task_id=?", (task_id,))
    model = Embedding()
    with TestClient(create_app(config_path, ModelProviders(embedding=model))) as client:
        old = client.get(f"{ADMIN}/tasks/{task_id}").json()
        assert old["status"] == "interrupted"
        assert not model.calls
        task = finish(client, client.post(f"{ADMIN}/tasks/{task_id}/retry"))
        assert task["status"] == "succeeded", task
        assert task["retry_of"] == task_id
        assert not model.calls


def test_missing_published_point_is_withdrawn_and_repairable(config_path):
    model = Embedding()
    app = create_app(config_path, ModelProviders(embedding=model))
    with TestClient(app) as client:
        doc = import_one(client, config_path)
        assert finish(client, client.post(f"{ADMIN}/index/build", json={}))["status"] == "succeeded"
        info = client.get(f"{ADMIN}/index/status").json()
        vectors = app.state.resources.vectors
        def remove_point(qdrant):
            points, _ = qdrant.scroll(info["collection_name"], limit=2)
            qdrant.delete(info["collection_name"], [points[0].id])
        vectors.call(remove_point)
        check = finish(client, client.post(f"{ADMIN}/index/check"))
        assert check["status"] == "failed", check
        assert client.get(f"{ADMIN}/corpus/documents/{doc}").json()["is_searchable"] is False
        assert client.get(f"{ADMIN}/index/status").json()["coverage"]["unindexed_documents"] == 1
        assert finish(client, client.post(f"{ADMIN}/index/build", json={}))["status"] == "succeeded"
        assert client.get(f"{ADMIN}/corpus/documents/{doc}").json()["is_searchable"] is True
        vectors.call(lambda qdrant: qdrant.delete_collection(info["collection_name"]))
        health = client.get("/api/v1/health")
        assert health.status_code == 503
        assert health.json()["components"]["index"] == "unavailable"
        assert client.get(f"{ADMIN}/index/status").json()["health"] == "unavailable"
        assert not client.get(f"{ADMIN}/corpus/documents/{doc}").json()["is_searchable"]


def test_offline_batch_and_integrity(config_path):
    model = Embedding()
    app = create_app(config_path, ModelProviders(embedding=model))
    with TestClient(app) as client:
        inbox = config_path.parent / "corpus/inbox"
        for number in range(20):
            (inbox / f"{number}.txt").write_text(f"第 {number} 篇验证材料\n\n正文。", encoding="utf-8")
        assert client.post(f"{ADMIN}/corpus/import", json={}).json()["summary"]["created"] == 20
        built = finish(client, client.post(f"{ADMIN}/index/build", json={}))
        assert built["progress"]["published"] == 20
        assert sum(map(len, model.calls)) == 20
        status = client.get(f"{ADMIN}/index/status").json()
        assert status["coverage"]["current_documents"] == status["coverage"]["published_chunks"] == 20
        task = finish(client, client.post(f"{ADMIN}/index/check"))
        assert task["status"] == "succeeded", task
        assert len(client.get(f"{ADMIN}/index/versions").json()["items"]) == 1
        assert client.get(f"{ADMIN}/tasks/unknown").status_code == 404


def test_corpus_can_read_original_if_index_catalog_becomes_unavailable(config_path):
    app = create_app(config_path)
    with TestClient(app) as client:
        doc = import_one(client, config_path)
        with app.state.resources.sqlite.transaction(write=True) as db:
            db.execute("ALTER TABLE document_index_builds RENAME TO unavailable_builds")
        detail = client.get(f"{ADMIN}/corpus/documents/{doc}")
        assert detail.status_code == 200
        assert detail.json()["body"] == "第一段原文。"
        assert not detail.json()["is_searchable"]
        assert detail.json()["error_code"] == "INDEX_STORAGE_ERROR"
        assert client.get(f"{ADMIN}/index/status").status_code == 503


def test_task_keeps_provider_retryability(config_path):
    from app.modules.corpus_text import CorpusError

    class Rejected(Embedding):
        def embed(self, texts):
            raise CorpusError("EMBEDDING_SERVICE_ERROR", retryable=False)

    with TestClient(create_app(config_path, ModelProviders(embedding=Rejected()))) as client:
        import_one(client, config_path)
        task = finish(client, client.post(f"{ADMIN}/index/build", json={}))
        assert task["status"] == "failed"
        assert task["error"]["code"] == "EMBEDDING_SERVICE_ERROR"
        assert task["error"]["retryable"] is False
