import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import yaml
from fastapi.testclient import TestClient

from app.main import create_app

BASE = "/api/v1/admin/corpus"


def scan(client, **options):
    response = client.post(f"{BASE}/import", json={"mode": "scan", **options})
    assert response.status_code == 200, response.text
    assert response.json()["request_id"] == response.headers["x-request-id"]
    return response.json()


def test_versioned_import_and_restart(config_path):
    source = config_path.parent / "corpus/inbox/article.md"
    header = "---\nsource: journal\nsource_id: '42'\npublished_at: 2026-11-30\n---\n"
    with TestClient(create_app(config_path)) as client:
        source.write_bytes(b"\xef\xbb\xbf" + (header + "原文🙂\n").replace("\n", "\r\n").encode())
        first = scan(client)["items"][0]
        doc = f"{BASE}/documents/{first['document_id']}"
        assert (first["result"], first["version"]) == ("created", 1)
        assert scan(client)["summary"]["duplicate"] == 1
        source.write_text(header + "修订稿。\n", encoding="utf-8")
        assert scan(client)["items"][0]["version"] == 2
        source.write_text(header.replace("2026-11-30", "2026-12-01") + "修订稿。\n", encoding="utf-8")
        revised = scan(client)["items"][0]
        assert revised["version"] == 3 and not revised["content_changed"]

    with TestClient(create_app(config_path)) as client:
        assert client.get(doc).json()["body"] == "修订稿。\n"
        first = client.get(doc, params={"version": 1}).json()
        assert first["body"] == "原文🙂\n" and first["published_date"] == "2026-11-30"
        assert first["latest_version"] == 3 and first["version"] == 1
        assert len(client.get(doc + "/versions").json()["items"]) == 3
        assert client.get(doc, params={"version": 4}).status_code == 404
        assert client.get(BASE + "/documents?published_before=2026-11-30").json()["total"] == 0
        assert client.patch(doc + "/status", json={"is_active": False}).status_code == 200
        assert client.get(BASE + "/documents").json()["total"] == 0
        assert client.get(BASE + "/documents?is_active=all").json()["total"] == 1
        assert client.get(doc).json()["is_active"] is False


def test_batch_failures_and_conflict(config_path):
    inbox = config_path.parent / "corpus/inbox"
    with TestClient(create_app(config_path)) as client:
        (inbox / "bad.txt").write_bytes(b"\xff")
        for name in ("a", "b"):
            (inbox / f"{name}.md").write_text(f"---\nsource: site\nsource_id: '1'\n---\n{name}")
        (inbox / "ok.txt").write_text("独立原文")
        for expected in ("created", "duplicate"):
            summary = scan(client)["summary"]
            assert (summary[expected], summary["conflict"], summary["failed"]) == (1, 2, 1)
        assert client.get(BASE + "/documents").json()["total"] == 1
        response = client.post(BASE + "/import", json={"relative_path": "../documents"})
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "PATH_NOT_ALLOWED"


def test_concurrent_imports_share_one_version(config_path):
    with TestClient(create_app(config_path)) as client:
        (config_path.parent / "corpus/inbox/sample.txt").write_text("并发导入")
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda _: scan(client)["items"][0], range(4)))
        assert sorted(item["result"] for item in results) == ["created"] + ["duplicate"] * 3
        assert len({item["document_id"] for item in results}) == 1


def test_legacy_config_still_starts(config_path):
    config = yaml.safe_load(config_path.read_bytes())
    config.pop("corpus", None)
    config["storage"].pop("corpus_path", None)
    config_path.write_text(yaml.safe_dump(config))
    with TestClient(create_app(config_path)) as client:
        assert client.get("/api/v1/health").status_code == 200
        assert scan(client)["summary"]["total"] == 0


def test_archive_cannot_be_claimed_by_unrelated_db(config_path):
    with TestClient(create_app(config_path)) as client:
        (config_path.parent / "corpus/inbox/first.txt").write_text("原文")
        first = scan(client)["items"][0]["document_id"]
    original = config_path.read_bytes()
    config = yaml.safe_load(original)
    config["storage"]["sqlite_path"] = "unrelated.db"
    config_path.write_text(yaml.safe_dump(config))
    with TestClient(create_app(config_path)) as client:
        assert client.get("/api/v1/health").status_code == 503
        assert client.get(BASE + "/documents").status_code == 500
    config_path.write_bytes(original)
    with TestClient(create_app(config_path)) as client:
        assert client.get(BASE + "/documents/" + first).json()["body"] == "原文"


def test_offline_integrity_check(config_path):
    command = [sys.executable, "-m", "scripts.check_corpus", "--config", str(config_path)]
    with TestClient(create_app(config_path)) as client:
        (config_path.parent / "corpus/inbox/a.txt").write_bytes(b"original\r\n")
        doc_id = scan(client)["items"][0]["document_id"]
        assert subprocess.run(command, capture_output=True).returncode == 2
    checked = subprocess.run(command, capture_output=True, check=True)
    assert json.loads(checked.stdout)["checked_versions"] == 1
    source = config_path.parent / f"corpus/documents/{doc_id}/v0001/source.txt"
    assert source.read_bytes() == b"original\r\n"
    source.write_bytes(b"modified")
    checked = subprocess.run(command, capture_output=True)
    assert checked.returncode == 1
    assert json.loads(checked.stdout)["corrupt_versions"] == [{"document_id": doc_id, "version": 1}]


def test_configured_file_extensions(config_path):
    config = yaml.safe_load(config_path.read_bytes())
    config["corpus"]["allowed_extensions"] = ["txt"]
    config_path.write_text(yaml.safe_dump(config))
    with TestClient(create_app(config_path)) as client:
        inbox = config_path.parent / "corpus/inbox"
        (inbox / "input.md").write_text("忽略")
        (inbox / "input.TXT").write_text("导入")
        assert [item["file_name"] for item in scan(client)["items"]] == ["input.TXT"]


def test_empty_database_cannot_claim_second_archive(config_path):
    with TestClient(create_app(config_path)) as client:
        assert scan(client)["summary"]["total"] == 0
    original = config_path.read_bytes()
    config = yaml.safe_load(original)
    config["storage"]["corpus_path"] = "elsewhere"
    config_path.write_text(yaml.safe_dump(config))
    with TestClient(create_app(config_path)) as client:
        assert client.get("/api/v1/health").status_code == 503
    config_path.write_bytes(original)
    with TestClient(create_app(config_path)) as client:
        assert client.get("/api/v1/health").status_code == 200
        big = 2**63
        assert client.get(f"{BASE}/documents?offset={big}").status_code == 422
        assert client.get(f"{BASE}/documents/unknown?version={big}").status_code == 422
