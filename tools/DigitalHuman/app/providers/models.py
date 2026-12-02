from dataclasses import dataclass
from typing import Protocol


class EmbeddingProvider(Protocol):
    def embed(self, texts: list[str]) -> list[list[float]]: ...


class LLMProvider(Protocol):
    def generate(self, messages: list[dict[str, str]], options: dict[str, object]) -> str: ...


@dataclass(frozen=True, slots=True)
class ModelProviders:
    embedding: EmbeddingProvider | None = None
    llm: LLMProvider | None = None
