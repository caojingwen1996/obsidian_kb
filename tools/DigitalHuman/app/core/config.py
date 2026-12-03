import os
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Literal

import yaml
from dotenv import dotenv_values
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    StringConstraints,
    ValidationError,
)


class ConfigurationError(ValueError):
    """A startup diagnostic safe to display in logs."""


def _require_enabled(value: bool) -> bool:
    if not value:
        raise ValueError("must be enabled")
    return value


Enabled = Annotated[bool, AfterValidator(_require_enabled)]
NonEmpty = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
EnvName = Annotated[str, StringConstraints(pattern=r"^[A-Za-z_][A-Za-z0-9_]*$")]


class _Section(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class _App(_Section):
    mode: Literal["local"]
    single_user: Enabled
    persona_id: NonEmpty


class _Server(_Section):
    host: Literal["127.0.0.1"]
    port: Annotated[int, Field(ge=8000, le=8000)]
    workers: Annotated[int, Field(ge=1, le=1)]
    api_prefix: Literal["/api/v1"]
    docs_enabled: Enabled


class _Storage(_Section):
    sqlite_path: NonEmpty
    corpus_path: NonEmpty = "./corpus"


class _Corpus(_Section):
    author_name: NonEmpty | None = None
    author_aliases: list[NonEmpty] = Field(default_factory=list)
    inbox_dir: NonEmpty = "inbox"
    archive_dir: NonEmpty = "documents"
    allowed_extensions: list[Literal["md", "txt"]] = Field(default_factory=lambda: ["md", "txt"], min_length=1)
    encoding: Literal["utf-8"] = "utf-8"
    normalizer_version: Literal["v1"] = "v1"
    max_file_bytes: Annotated[int, Field(gt=0)] = 2 * 1024 * 1024
    max_batch_files: Annotated[int, Field(gt=0)] = 200


class _VectorStore(_Section):
    provider: Literal["qdrant"]
    mode: Literal["local"]
    path: NonEmpty


class _Model(_Section):
    base_url: HttpUrl
    api_key_env: EnvName


class _Embedding(_Model):
    provider: Literal["siliconflow"]
    model: NonEmpty


class _LLM(_Model):
    provider: Literal["deepseek"]
    model_env: EnvName


class _Config(_Section):
    app: _App
    server: _Server
    corpus: _Corpus = Field(default_factory=_Corpus)
    storage: _Storage
    vector_store: _VectorStore
    embedding: _Embedding
    llm: _LLM


@dataclass(frozen=True, slots=True)
class Settings:
    sqlite_path: Path
    qdrant_path: Path
    inbox: Path
    archive: Path
    persona_id: str
    author: str
    author_aliases: tuple[str, ...]
    allowed_extensions: frozenset[str]
    max_file_bytes: int
    max_batch_files: int
    embedding_configured: bool
    llm_configured: bool


def load_settings(path: Path) -> Settings:
    try:
        path = path.resolve()
        config = _Config.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
        sqlite_path = (path.parent / config.storage.sqlite_path).resolve()
        qdrant_path = (path.parent / config.vector_store.path).resolve()
        corpus_root = (path.parent / config.storage.corpus_path).resolve()
        folders = (config.corpus.inbox_dir, config.corpus.archive_dir)
        if any(Path(name).name != name or name in (".", "..") for name in folders):
            raise ValueError("Invalid corpus directories")
        inbox, archive = (corpus_root / name for name in folders)
        if inbox.name.casefold() == archive.name.casefold() or inbox.is_symlink() or archive.is_symlink():
            raise ValueError("Corpus directories must be distinct local directories")
        try:
            with path.with_name(".env").open(encoding="utf-8") as file:
                local_env = dotenv_values(stream=file, interpolate=False)
        except FileNotFoundError:
            local_env = {}
    except ValidationError as exc:
        # Only schema-defined locations are safe. Extra keys can contain user data.
        error = exc.errors(include_input=False, include_context=False, include_url=False)[0]
        fields = list(error["loc"])
        if error["type"] == "extra_forbidden":
            fields.pop()
        location = ".".join(map(str, fields)) or "root"
        raise ConfigurationError(f"Invalid configuration ({location})") from None
    except (ValueError, OSError, RuntimeError, yaml.YAMLError):
        raise ConfigurationError("Unable to read local configuration") from None

    def provided(name: str) -> bool:
        return bool((os.environ.get(name, local_env.get(name)) or "").strip())

    return Settings(
        sqlite_path=sqlite_path,
        qdrant_path=qdrant_path,
        inbox=inbox,
        archive=archive,
        persona_id=config.app.persona_id,
        author=config.corpus.author_name or config.app.persona_id,
        author_aliases=tuple(config.corpus.author_aliases),
        allowed_extensions=frozenset("." + ext for ext in config.corpus.allowed_extensions),
        max_file_bytes=config.corpus.max_file_bytes,
        max_batch_files=config.corpus.max_batch_files,
        embedding_configured=provided(config.embedding.api_key_env),
        llm_configured=provided(config.llm.api_key_env) and provided(config.llm.model_env),
    )
