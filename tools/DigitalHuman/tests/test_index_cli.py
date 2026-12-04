import json
from io import BytesIO

import pytest

from scripts import build_index


@pytest.mark.parametrize(("args", "endpoint", "state", "exit_code"), [
    (["--mode", "rebuild"], "/index/build", "succeeded", 0),
    (["--check"], "/index/check", "failed", 1),
])
def test_submit_once_and_wait_for_final_status(monkeypatch, capsys, args, endpoint, state, exit_code):
    calls = []

    def open_local(req, timeout):
        calls.append((req.full_url, req.get_method()))
        if len(calls) == 1:
            assert req.full_url.endswith(endpoint)
            assert req.get_method() == "POST"
            if endpoint.endswith("build"):
                assert json.loads(req.data)["mode"] == "rebuild"
            reply = {"task_id": "TASK-1", "status": "pending"}
        else:
            assert req.full_url.endswith("/tasks/TASK-1")
            assert req.get_method() == "GET"
            reply = {"task_id": "TASK-1", "status": state if len(calls) > 2 else "running"}
        return BytesIO(json.dumps(reply).encode())

    monkeypatch.setattr(build_index, "urlopen", open_local)
    monkeypatch.setattr(build_index.time, "sleep", lambda _: None)
    assert build_index.main(args) == exit_code
    assert len(calls) == 3
    assert json.loads(capsys.readouterr().out)["status"] == state
