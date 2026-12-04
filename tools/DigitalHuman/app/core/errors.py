import logging
import sys
from http import HTTPStatus
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import ConfigurationError
from app.core.resources import ResourceBusy
from app.modules.corpus_text import CorpusError

logger = logging.getLogger("digitalhuman")


class ErrorDetail(BaseModel):
    code: str
    message: str
    retryable: bool


class ErrorResponse(BaseModel):
    request_id: str
    error: ErrorDetail


class SafeLifespanErrors:
    """Replace Starlette's traceback in the failure event sent to the server."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "lifespan":
            await self.app(scope, receive, send)
            return

        async def send_status(message: Message) -> None:
            if message["type"] in {"lifespan.startup.failed", "lifespan.shutdown.failed"}:
                cause = sys.exception()
                detail = "Local resource failure"
                if isinstance(cause, (ConfigurationError, ResourceBusy)):
                    detail = str(cause)
                message = {**message, "message": detail}
            await send(message)

        await self.app(scope, receive, send_status)


def install_error_handlers(app: FastAPI) -> None:
    app.add_middleware(SafeLifespanErrors)

    def error_response(request, status, code, message, headers=None, retryable=None):
        error = ErrorDetail(code=code, message=message, retryable=status in (502, 503, 504) if retryable is None else retryable)
        body = ErrorResponse(request_id=request.state.request_id, error=error)
        logger.warning("request_id=%s component=api code=%s", body.request_id, code)
        return JSONResponse(body.model_dump(), status_code=status, headers=headers)

    @app.middleware("http")
    async def identify_request(request: Request, call_next):
        request.state.request_id = uuid4().hex
        try:
            response = await call_next(request)
        except Exception:
            response = error_response(request, 500, "INTERNAL_ERROR", "服务内部错误")
        response.headers["X-Request-ID"] = request.state.request_id
        return response

    @app.exception_handler(CorpusError)
    async def corpus_error(request, exc):
        return error_response(request, exc.status, exc.code, exc.message, retryable=exc.retryable)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        if request.url.path == "/api/v1/admin/index/build":
            return error_response(request, 422, "INVALID_INDEX_REQUEST", "索引请求参数无效")
        return error_response(request, 422, "VALIDATION_ERROR", "请求参数无效")

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        status = HTTPStatus(exc.status_code)
        return error_response(request, status, status.name, status.phrase, exc.headers)
