from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.errors import ErrorResponse
from app.modules.corpus_text import CorpusError
from app.core.tasks import TaskExecutor

router = APIRouter(prefix="/api/v1/admin", tags=["语料索引"],
                   responses={code: {"model": ErrorResponse} for code in (404, 409, 422, 503)})


class BuildRequest(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    mode: Literal["incremental", "rebuild"] = "incremental"
    document_ids: list[str] | None = Field(default=None, min_length=1)
    expected_index_version: str | None = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def validate_scope(self):
        if self.document_ids is not None:
            if self.mode == "rebuild" or any(not item.strip() for item in self.document_ids):
                raise ValueError("Invalid document selection")
            self.document_ids = sorted(set(self.document_ids))
        return self


class Submission(BaseModel):
    task_id: str
    status: Literal["pending"]
    status_url: str


class Coverage(BaseModel):
    active_documents: int
    published_documents: int
    current_documents: int
    stale_documents: int
    unindexed_documents: int
    latest_build_failed_documents: int
    published_chunks: int = Field(description="SQLite 发布范围内登记的片段数")


class IndexStatus(BaseModel):
    index_version: str | None
    collection_name: str | None
    status: Literal["active", "not_initialized"]
    health: Literal["ok", "unavailable"]
    embedding_model: str | None
    dimension: int | None
    config_fingerprint: str | None
    coverage: Coverage
    last_task_id: str | None


def tasks(request: Request) -> TaskExecutor:
    service = request.app.state.tasks
    if service is None:
        raise CorpusError("INDEX_STORAGE_ERROR", retryable=True)
    return service


@router.post("/index/build", status_code=202, response_model=Submission)
def build(payload: BuildRequest, request: Request):
    """固定本次文档版本并提交串行后台构建。"""
    return tasks(request).submit("index_build", lambda: request.app.state.index_builder.plan(
        payload.mode, payload.document_ids, payload.expected_index_version))


@router.get("/index/status", response_model=IndexStatus)
def status(request: Request):
    service = tasks(request)
    status = request.app.state.index.get_index_status()
    status["health"] = "ok"
    if status["index_version"] and not request.app.state.index_builder.collection_available(status):
        status["health"] = "unavailable"
    return {**status, "last_task_id": service.last_id()}


@router.get("/index/versions")
def versions(request: Request):
    tasks(request)
    return {"items": request.app.state.index.list_versions()}


@router.post("/index/check", status_code=202, response_model=Submission)
def check(request: Request):
    """检查物理 Point 与 SQLite 发布记录，撤回已确认损坏的文档。"""
    return tasks(request).submit("index_check", dict)


@router.get("/tasks/{task_id}")
def get_task(task_id: str, request: Request):
    return tasks(request).get(task_id)


@router.post("/tasks/{task_id}/retry", status_code=202, response_model=Submission)
def retry(task_id: str, request: Request):
    return tasks(request).retry(task_id)
