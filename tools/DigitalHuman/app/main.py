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
from app.api.index import router as index_router
from app.core.config import Settings, load_settings
from app.core.errors import install_error_handlers
from app.core.resources import Resources
from app.core.tasks import TaskExecutor, TaskHandler
from app.modules.corpus_text import CorpusError
from app.modules.index_build import IndexBuilder
from app.providers.embedding import create_embedding_provider
from app.providers.models import ModelProviders
from app.repositories.corpus import CorpusRepository
from app.repositories.corpus_owner import bind_archive
from app.repositories.index import IndexRepository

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


def _open_index(application: FastAPI, stack: ExitStack):
    state = application.state
    state.index = state.index_builder = state.tasks = None
    if state.corpus is None:
        return
    repo = IndexRepository(state.resources.sqlite, state.corpus)
    try:
        repo.initialize()
        builder = IndexBuilder(repo, state.resources.vectors, state.settings, state.providers.embedding)
        service = TaskExecutor(state.resources.sqlite, {
            "index_build": TaskHandler(builder.execute, builder.validate_retry),
            "index_check": TaskHandler(lambda task_id, plan, progress: builder.check_integrity(task_id, progress)),
        })
        stack.callback(service.close)
        stack.callback(builder.stop_event.set)
        service.initialize()
    except (OSError, sqlite3.Error, RuntimeError, CorpusError):
        logging.getLogger("digitalhuman").warning("component=index code=INDEX_STORAGE_ERROR")
        return
    state.index, state.index_builder, state.tasks = repo, builder, service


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
            application.state.providers = providers if providers is not None else ModelProviders(
                embedding=create_embedding_provider(settings))
            await run_in_threadpool(_open_index, application, stack)
            yield
        finally:
            await run_in_threadpool(stack.close)

    application = FastAPIOffline(
        title="DigitalHuman", version="0.1.0", redoc_url=None,
        lifespan=lifespan, swagger_ui_parameters={"validatorUrl": None},
    )
    application.include_router(router)
    application.include_router(corpus_router)
    application.include_router(index_router)
    install_error_handlers(application)
    return application


app = create_app()
