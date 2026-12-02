import json
import sqlite3
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Lock

from qdrant_client import QdrantClient


class VectorStore:
    def __init__(self, path: Path):
        self.path = path
        self._pool: ThreadPoolExecutor | None = None
        self._client: QdrantClient | None = None
        self._gate = Lock()

    def _collection_names(self) -> set[str]:
        metadata = json.loads((self.path / "meta.json").read_text(encoding="utf-8"))
        collections = metadata["collections"]
        if not isinstance(collections, dict):
            raise ValueError("Invalid collection metadata")
        return set(collections)

    def _open_client(self) -> None:
        # Local mode creates missing metadata and collection databases on open.
        # Preserve evidence of incomplete storage for operator recovery.
        meta = self.path / "meta.json"
        if meta.exists():
            collections = self.path / "collection"
            expected = {(collections / name / "storage.sqlite").resolve()
                        for name in self._collection_names()}
            actual = {database.resolve() for database in collections.rglob("storage.sqlite")}
            if actual != expected:
                raise ValueError("Collection files differ from metadata")
            for database in expected:
                if not database.is_relative_to(collections):
                    raise ValueError("Invalid collection path")
                with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as conn:
                    conn.execute("SELECT id, point FROM points LIMIT 0")
        elif self.path.exists() and any(self.path.iterdir()):
            raise ValueError("Missing vector metadata")
        self._client = QdrantClient(path=str(self.path))

    def open(self) -> None:
        pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="qdrant-local")
        try:
            pool.submit(self._open_client).result()
        except BaseException:
            pool.shutdown()
            raise
        with self._gate:
            self._pool = pool

    def call[T](self, operation: Callable[[QdrantClient], T]) -> T:
        with self._gate:
            if self._pool is None or self._client is None:
                raise RuntimeError("Qdrant unavailable")
            result = self._pool.submit(operation, self._client)
        return result.result()

    def probe(self) -> None:
        def check(client: QdrantClient) -> None:
            names = {entry.name for entry in client.get_collections().collections}
            if names != self._collection_names():
                raise ValueError("Inconsistent collection metadata")

        self.call(check)

    def _close_client(self) -> None:
        client, self._client = self._client, None
        if client is not None:
            client.close()

    def close(self) -> None:
        with self._gate:
            pool, self._pool = self._pool, None
            if pool is None:
                return
            closed = pool.submit(self._close_client)
        try:
            closed.result()
        finally:
            pool.shutdown()
