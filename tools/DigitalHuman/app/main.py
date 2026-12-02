import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi_offline import FastAPIOffline
from starlette.concurrency import run_in_threadpool

from app.api.health import router
from app.core.config import load_settings
from app.core.errors import install_error_handlers
from app.core.resources import Resources
from app.providers.models import ModelProviders

DEFAULT_CONFIG = Path(__file__).resolve().parents[1] / "config.yaml"


def get_providers(request: Request) -> ModelProviders:
    return request.app.state.providers


def create_app(config_path: Path | None = None, providers: ModelProviders | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        path = config_path or Path(os.environ.get("DH_CONFIG", DEFAULT_CONFIG))
        settings = await run_in_threadpool(load_settings, path)
        resources = Resources(settings.sqlite_path, settings.qdrant_path)
        await run_in_threadpool(resources.__enter__)
        try:
            application.state.settings = settings
            application.state.resources = resources
            application.state.providers = providers if providers is not None else ModelProviders()
            yield
        finally:
            await run_in_threadpool(resources.__exit__, None, None, None)

    application = FastAPIOffline(
        title="DigitalHuman", version="0.1.0", redoc_url=None,
        lifespan=lifespan, swagger_ui_parameters={"validatorUrl": None},
    )
    application.include_router(router)
    install_error_handlers(application)
    return application


app = create_app()
