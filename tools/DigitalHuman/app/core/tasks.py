"""Persist management tasks before dispatching to the single local worker."""

import json
import logging
import sqlite3
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from threading import Lock
from uuid import uuid4

from app.modules.corpus_text import CorpusError, ERRORS
from app.repositories.sqlite import SQLiteStore


def _detail(code):
    error = CorpusError(code, retryable=code in {
        "EMBEDDING_RATE_LIMIT", "EMBEDDING_TIMEOUT", "EMBEDDING_SERVICE_ERROR",
        "VECTOR_STORE_ERROR", "INDEX_STORAGE_ERROR", "TASK_INTERRUPTED",
    })
    return {"code": error.code, "message": error.message, "retryable": error.retryable}


@dataclass(frozen=True)
class TaskHandler:
    execute: Callable[[str, dict, Callable[[dict], None]], dict]
    validate_retry: Callable[[dict, str], None] | None = None


class TaskExecutor:
    def __init__(self, sqlite: SQLiteStore, handlers: dict[str, TaskHandler]):
        self.sqlite = sqlite
        self.handlers = handlers
        self.gate = Lock()
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="management-task")

    def initialize(self):
        with self.sqlite.transaction(write=True) as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS tasks (
                task_id TEXT PRIMARY KEY, task_type TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN
                  ('pending','running','succeeded','failed','interrupted')),
                plan TEXT NOT NULL, root_task_id TEXT NOT NULL, retry_of TEXT REFERENCES tasks,
                progress TEXT NOT NULL, result TEXT, error TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                started_at TEXT, finished_at TEXT
            )""")
            conn.execute("""CREATE UNIQUE INDEX IF NOT EXISTS one_active_management_task
                ON tasks ((1)) WHERE status IN ('pending','running')""")
            conn.execute("""UPDATE tasks SET status='interrupted', error=?, finished_at=CURRENT_TIMESTAMP
                WHERE status IN ('pending','running')""", (json.dumps(_detail("TASK_INTERRUPTED")),))

    def close(self):
        self.worker.shutdown(wait=True)

    def _ensure_idle(self):
        with self.sqlite.transaction() as conn:
            if conn.execute("SELECT 1 FROM tasks WHERE status IN ('pending','running')").fetchone():
                raise CorpusError("INDEX_TASK_CONFLICT")

    def submit(self, kind: str, make_plan: Callable[[], dict]):
        with self.gate:
            self._ensure_idle()
            return self._enqueue(kind, make_plan())

    def retry(self, task_id):
        with self.gate:
            self._ensure_idle()
            with self.sqlite.transaction() as conn:
                row = conn.execute("""SELECT task_type,status,plan,root_task_id FROM tasks
                    WHERE task_id=?""", (task_id,)).fetchone()
            if row is None:
                raise CorpusError("TASK_NOT_FOUND")
            kind, status, plan_json, root_id = row
            if status not in {"failed", "interrupted"}:
                raise CorpusError("TASK_NOT_RETRYABLE")
            plan = json.loads(plan_json)
            handler = self.handlers.get(kind)
            if handler is None:
                raise CorpusError("TASK_NOT_RETRYABLE")
            if handler.validate_retry is not None:
                handler.validate_retry(plan, root_id)
            return self._enqueue(kind, plan, root_id=root_id, retry_of=task_id)

    def _enqueue(self, kind, plan, root_id=None, retry_of=None):
        task_id = f"TASK-{uuid4().hex}"
        progress = {"unit": "document", "total": len(plan.get("documents", [])),
                    "processed": 0, "published": 0, "skipped": 0, "failed": 0, "superseded": 0}
        root_id = root_id or task_id
        with self.sqlite.transaction(write=True) as conn:
            conn.execute("""INSERT INTO tasks
                (task_id,task_type,status,plan,root_task_id,retry_of,progress)
                VALUES (?,?,'pending',?,?,?,?)""",
                (task_id, kind, json.dumps(plan), root_id, retry_of, json.dumps(progress)))
        self.worker.submit(self._run, task_id, kind, root_id, plan)
        return {"task_id": task_id, "status": "pending", "status_url": f"/api/v1/admin/tasks/{task_id}"}

    def _run(self, task_id, kind, root_id, plan):
        with self.sqlite.transaction(write=True) as conn:
            count = conn.execute("""UPDATE tasks SET status='running', started_at=CURRENT_TIMESTAMP
                WHERE task_id=? AND status='pending'""", (task_id,)).rowcount
        if not count:
            return

        def progress(value):
            with self.sqlite.transaction(write=True) as conn:
                conn.execute("UPDATE tasks SET progress=? WHERE task_id=?", (json.dumps(value), task_id))

        result, error = None, None
        try:
            result = self.handlers[kind].execute(root_id, plan, progress)
            if result.get("errors"):
                first = result["errors"][0]
                code = first.get("code", "INDEX_BUILD_FAILED")
                error = _detail(code if code in ERRORS else "INDEX_BUILD_FAILED")
                if "retryable" in first:
                    error["retryable"] = first["retryable"]
        except CorpusError as exc:
            error = {"code": exc.code, "message": exc.message, "retryable": exc.retryable}
        except Exception:
            logging.getLogger("digitalhuman").error("task_id=%s code=INDEX_BUILD_FAILED", task_id)
            error = _detail("INDEX_BUILD_FAILED")
        status = "succeeded"
        if error:
            status = "interrupted" if error["code"] == "TASK_INTERRUPTED" else "failed"
        with self.sqlite.transaction(write=True) as conn:
            conn.execute("""UPDATE tasks SET status=?, finished_at=CURRENT_TIMESTAMP,
                result=?, error=? WHERE task_id=?""",
                (status, json.dumps(result), json.dumps(error), task_id))

    def get(self, task_id):
        with self.sqlite.transaction() as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute("""SELECT task_id,task_type,status,retry_of,progress,result,error,
                created_at,started_at,finished_at FROM tasks WHERE task_id=?""", (task_id,)).fetchone()
        if row is None:
            raise CorpusError("TASK_NOT_FOUND")
        record = dict(row)
        for key in ("progress", "result", "error"):
            record[key] = json.loads(record[key]) if record[key] else None
        return record

    def last_id(self):
        with self.sqlite.transaction() as conn:
            row = conn.execute("SELECT task_id FROM tasks ORDER BY rowid DESC LIMIT 1").fetchone()
        return row[0] if row else None
