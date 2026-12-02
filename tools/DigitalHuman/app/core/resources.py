import fcntl
import logging
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from pathlib import Path
from types import TracebackType
from typing import Self

from app.providers.vectors import VectorStore
from app.repositories.sqlite import SQLiteStore

logger = logging.getLogger("digitalhuman")


class ResourceBusy(RuntimeError):
    """A local storage component is owned by another instance."""


@contextmanager
def _exclusive(path: Path, component: str, *, existing: bool = False) -> Iterator[None]:
    with path.open("r+b" if existing else "a+b") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ResourceBusy(f"{component} storage busy") from None
        yield


class Resources:
    def __init__(self, sqlite_path: Path, qdrant_path: Path):
        self.sqlite = SQLiteStore(sqlite_path.resolve())
        self.vectors = VectorStore(qdrant_path.resolve())
        self._stack = ExitStack()

    def _open_store(self, component: str, store: SQLiteStore | VectorStore) -> None:
        try:
            path = store.path
            path.parent.mkdir(parents=True, exist_ok=True)
            # Serialize DigitalHuman starts before Qdrant inspects any existing data.
            self._stack.enter_context(_exclusive(path.with_name(path.name + ".lock"), component))
            if isinstance(store, VectorStore):
                native_lock = path / ".lock"
                if native_lock.exists():
                    with _exclusive(native_lock, component, existing=True):
                        pass
            store.open()
            self._stack.callback(store.close)
        except ResourceBusy:
            raise
        except Exception as exc:
            # The SDK also takes its own lock, covering an external client that
            # acquired it after our preflight.
            if (component == "qdrant" and isinstance(exc, RuntimeError)
                    and "already accessed by another instance of Qdrant client" in str(exc)):
                raise ResourceBusy("qdrant storage busy") from None
            logger.warning("component=%s code=STORAGE_UNAVAILABLE", component)

    def __enter__(self) -> Self:
        try:
            self._open_store("sqlite", self.sqlite)
            self._open_store("qdrant", self.vectors)
        except BaseException:
            self._stack.close()
            raise
        return self

    def probe(self) -> dict[str, str]:
        status = {}
        for name, store in (("sqlite", self.sqlite), ("qdrant", self.vectors)):
            try:
                store.probe()
            except Exception:
                status[name] = "unavailable"
            else:
                status[name] = "ready"
        return status

    def __exit__(self, exc_type: type[BaseException] | None, exc: BaseException | None,
                 tb: TracebackType | None) -> None:
        self._stack.close()
