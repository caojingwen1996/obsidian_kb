"""Crash the writer after its first successful batch, then restart both stores."""

import multiprocessing
import os
import time

import yaml
from fastapi.testclient import TestClient

from app.main import create_app
from app.providers.models import ModelProviders
from test_index_api import ADMIN, Embedding, finish, import_one


def crash_during_second_batch(config_path, pipe):
    class CrashAfterFirst(Embedding):
        def embed(self, texts):
            if self.calls:
                pipe.send(("first_batch", self.calls[0]))
                os._exit(17)
            return super().embed(texts)

    with TestClient(create_app(config_path, ModelProviders(embedding=CrashAfterFirst()))) as client:
        import_one(client, config_path, body="原文甲乙丙丁戊己庚辛壬癸" * 30)
        submission = client.post(f"{ADMIN}/index/build", json={})
        if submission.status_code != 202:
            raise AssertionError(submission.text)
        time.sleep(10)


def test_partial_write_survives_process_exit(config_path):
    config = yaml.safe_load(config_path.read_bytes())
    config["chunking"] = dict(target_chars=40, max_chars=45, overlap_chars=5, min_boundary_chars=20)
    config["embedding"]["batch_size"] = 1
    config.setdefault("indexing", {})["write_batch_size"] = 1
    config_path.write_text(yaml.safe_dump(config), encoding="utf-8")
    ctx = multiprocessing.get_context("spawn")
    receiver, sender = ctx.Pipe(duplex=False)
    proc = ctx.Process(target=crash_during_second_batch, args=(config_path, sender))
    proc.start()
    sender.close()
    try:
        proc.join(timeout=20)
        assert proc.exitcode == 17
        assert receiver.poll(1)
        _, checkpointed = receiver.recv()
    finally:
        if proc.is_alive():
            proc.kill()
            proc.join()
        proc.close()
        receiver.close()

    model = Embedding()
    with TestClient(create_app(config_path, ModelProviders(embedding=model))) as client:
        index = client.get(f"{ADMIN}/index/status").json()
        assert index["coverage"]["published_documents"] == 0
        original = client.get(f"{ADMIN}/tasks/{index['last_task_id']}").json()
        assert original["status"] == "interrupted"
        assert not model.calls
        task = finish(client, client.post(f"{ADMIN}/tasks/{original['task_id']}/retry"))
        assert task["status"] == "succeeded", task
        assert model.calls and checkpointed[0] not in [text for batch in model.calls for text in batch]
        assert client.get(f"{ADMIN}/index/status").json()["coverage"]["current_documents"] == 1
