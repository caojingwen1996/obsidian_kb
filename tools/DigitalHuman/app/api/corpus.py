from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from app.core.errors import ErrorDetail, ErrorResponse
from app.modules.corpus_scan import scan_documents
from app.modules.corpus_text import CorpusError
from app.repositories.corpus import CorpusRepository

router = APIRouter(
    prefix="/api/v1/admin/corpus", tags=["语料管理"],
    responses={status: {"model": ErrorResponse} for status in (404, 409, 422, 500)},
)
DocType = Literal["article", "post", "comment", "reply", "conversation", "other"]


class ScanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    mode: Literal["scan"] = "scan"
    relative_path: str = Field(default=".", min_length=1)
    recursive: bool = True


class ImportItem(BaseModel):
    file_name: str
    result: Literal["created", "duplicate", "updated", "failed", "conflict"]
    document_id: str | None = None
    version: int | None = None
    content_changed: bool | None = None
    error: ErrorDetail | None = None


class Counts(BaseModel):
    total: int
    created: int
    updated: int
    duplicate: int
    conflict: int
    failed: int


class ImportResult(BaseModel):
    request_id: str
    summary: Counts
    items: list[ImportItem]


class DocumentSummary(BaseModel):
    document_id: str
    version: int
    latest_version: int
    title: str
    author: str
    doc_type: DocType
    is_active: bool
    content_hash: str
    version_hash: str
    source: str | None = None
    source_id: str | None = None
    source_url: str | None = None
    published_at: str | None = None
    published_date: str | None = None
    index_status: str | None = None
    published_document_version: int | None = None
    index_version: str | None = None
    is_searchable: bool = False
    stale: bool = False
    published_chunk_count: int = 0
    error_code: str | None = None


class Document(DocumentSummary):
    body: str
    body_length: int
    raw_hash: str
    parent_document_id: str | None = None
    collected_at: str
    normalizer_version: str


class DocumentPage(BaseModel):
    total: int
    items: list[DocumentSummary]


class VersionSummary(BaseModel):
    version: int
    title: str
    content_hash: str
    version_hash: str
    created_at: str


class Versions(BaseModel):
    items: list[VersionSummary]


class StatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    is_active: bool


class StatusResult(BaseModel):
    document_id: str
    is_active: bool


class Statistics(BaseModel):
    total_documents: int
    total_versions: int
    active_documents: int
    inactive_documents: int
    by_type: dict[str, int]


def repository(request: Request) -> CorpusRepository:
    if request.app.state.corpus is None:
        raise CorpusError("STORAGE_ERROR")
    return request.app.state.corpus


Repo = Annotated[CorpusRepository, Depends(repository)]


@router.post("/import", response_model=ImportResult, response_model_exclude_none=True)
def import_corpus(payload: ScanRequest, request: Request, repo: Repo):
    settings = request.app.state.settings
    batch = scan_documents(repo, settings.inbox, payload.relative_path, payload.recursive,
                           settings.max_batch_files, settings.max_file_bytes,
                           settings.author, settings.author_aliases, settings.allowed_extensions)
    return {"request_id": request.state.request_id, **batch}


def _add_index_status(request: Request, documents: list[dict]):
    state = request.app.state
    if not documents:
        return
    try:
        if state.index is None:
            raise CorpusError("INDEX_STORAGE_ERROR")
        statuses = state.index.get_document_index_statuses([doc["document_id"] for doc in documents])
        active = state.index.get_active_index()
        available = active is not None and state.index_builder.collection_available(active)
    except CorpusError as exc:
        if exc.code != "INDEX_STORAGE_ERROR":
            raise
        for document in documents:
            document.update(index_status="unknown", error_code=exc.code, is_searchable=False)
        return
    for document in documents:
        status = statuses.get(document["document_id"])
        if status:
            document.update(status)
            document["is_searchable"] = (available and status["index_version"] == active["index_version"]
                                         and status["is_searchable"])


@router.get("/documents", response_model=DocumentPage)
def list_documents(request: Request, repo: Repo, doc_type: DocType | None = None, source: str | None = None,
                   published_before: date | None = None, published_after: date | None = None,
                   is_active: Literal["true", "false", "all"] = "true",
                   limit: Annotated[int, Query(ge=1, le=200)] = 50,
                   offset: Annotated[int, Query(ge=0, le=2**63 - 1)] = 0):
    if published_before and published_after and published_before < published_after:
        raise CorpusError("INVALID_METADATA")
    filters = {"doc_type": doc_type, "source": source,
               "published_before": published_before and published_before.isoformat(),
               "published_after": published_after and published_after.isoformat(),
               "is_active": {"true": True, "false": False, "all": None}[is_active]}
    with repo.lock:
        page = repo.list_documents(filters, limit=limit, offset=offset)
        _add_index_status(request, page["items"])
    return page


@router.get("/documents/{document_id}", response_model=Document)
def get_document(request: Request, repo: Repo, document_id: str, version: Annotated[int | None, Query(ge=1, le=2**63 - 1)] = None):
    with repo.lock:
        document = repo.get_document(document_id, version)
        _add_index_status(request, [document])
    return document


@router.get("/documents/{document_id}/versions", response_model=Versions)
def versions(repo: Repo, document_id: str):
    return {"items": repo.list_versions(document_id)}


@router.patch("/documents/{document_id}/status", response_model=StatusResult)
def set_status(repo: Repo, document_id: str, payload: StatusUpdate):
    return repo.set_active(document_id, payload.is_active)


@router.get("/statistics", response_model=Statistics)
def statistics(repo: Repo):
    return repo.statistics()
