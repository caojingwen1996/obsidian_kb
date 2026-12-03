import logging
import os
import sqlite3
from contextlib import ExitStack, asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi_offline import FastAPIOffline
from starlette.concurrency import run_in_threadpool

from app.api.corpus import router as corpus_router
from app.api.health import router
from app.core.config import Settings, load_settings
from app.core.errors import install_error_handlers
from app.core.resources import Resources
from app.providers.models import ModelProviders
from app.modules.corpus_text import CorpusError
from app.repositories.corpus import CorpusRepository
from app.repositories.corpus_owner import bind_archive

DEFAULT_CONFIG = Path(__file__).resolve().parents[1] / "config.yaml"


def _open_corpus(settings: Settings, resources: Resources, stack: ExitStack) -> CorpusRepository | None:
    repo = CorpusRepository(resources.sqlite, settings.archive, settings.persona_id, settings.author)
    try:
        stack.enter_context(bind_archive(resources.sqlite, settings.archive))
        repo.initialize()
        settings.inbox.mkdir(parents=True, exist_ok=True)
    except (OSError, sqlite3.Error, RuntimeError, CorpusError):
        logging.getLogger("digitalhuman").warning("component=corpus code=STORAGE_ERROR")
        stack.close()
        return None
    return repo


def get_providers(request: Request) -> ModelProviders:
    return request.app.state.providers


def create_app(config_path: Path | None = None, providers: ModelProviders | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        path = config_path or Path(os.environ.get("DH_CONFIG", DEFAULT_CONFIG))
        settings = await run_in_threadpool(load_settings, path)
        resources = Resources(settings.sqlite_path, settings.qdrant_path)
        stack = ExitStack()
        await run_in_threadpool(stack.enter_context, resources)
        try:
            corpus_stack = stack.enter_context(ExitStack())
            application.state.corpus = await run_in_threadpool(_open_corpus, settings, resources, corpus_stack)
            application.state.settings = settings
            application.state.resources = resources
            application.state.providers = providers if providers is not None else ModelProviders()
            yield
        finally:
            await run_in_threadpool(stack.close)

    application = FastAPIOffline(
        title="DigitalHuman", version="0.1.0", redoc_url=None,
        lifespan=lifespan, swagger_ui_parameters={"validatorUrl": None},
    )
    application.include_router(router)
    application.include_router(corpus_router)
    install_error_handlers(application)
    return application


app = create_app()
