import logging
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.core.errors import ErrorDetail

logger = logging.getLogger("digitalhuman")
router = APIRouter()


class Components(BaseModel):
    corpus: Literal["ready", "unavailable"]
    sqlite: Literal["ready", "unavailable"]
    qdrant: Literal["ready", "unavailable"]
    index: Literal["not_built", "unknown"]
    embedding: Literal["configured", "unconfigured"]
    llm: Literal["configured", "unconfigured"]


class Health(BaseModel):
    request_id: str
    status: Literal["ok"] = "ok"
    components: Components


class DegradedHealth(BaseModel):
    request_id: str
    status: Literal["degraded"] = "degraded"
    components: Components
    error: ErrorDetail


@router.get("/api/v1/health", response_model=Health, responses={503: {"model": DegradedHealth}})
def health(request: Request):
    """检查本地依赖，不向模型服务发起请求。"""
    settings = request.app.state.settings
    storage = request.app.state.resources.probe()
    storage["corpus"] = "ready" if request.app.state.corpus is not None and storage["sqlite"] == "ready" else "unavailable"
    components = Components(
        **storage,
        index="not_built" if storage["sqlite"] == "ready" else "unknown",
        embedding="configured" if settings.embedding_configured else "unconfigured",
        llm="configured" if settings.llm_configured else "unconfigured",
    )
    request_id = request.state.request_id
    failed = [name for name, status in storage.items() if status != "ready"]
    if failed:
        logger.warning("request_id=%s component=%s code=STORAGE_UNAVAILABLE",
                       request_id, ",".join(failed))
        degraded = DegradedHealth(
            request_id=request_id, components=components,
            error=ErrorDetail(code="STORAGE_UNAVAILABLE", message="本地存储不可用", retryable=True),
        )
        # A concrete response bypasses the endpoint's success-only response model.
        return JSONResponse(degraded.model_dump(), status_code=503)
    return Health(request_id=request_id, components=components)
