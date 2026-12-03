import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from threading import Condition


class SQLiteStore:
    def __init__(self, path: Path):
        self.path = path
        self._condition = Condition()
        self._ready = False
        self._active = 0

    def _connect(self, *, allow_create: bool = False) -> sqlite3.Connection:
        mode = "rw"
        try:
            if self.path.stat().st_size == 0:
                # SQLite accepts a truncated file as a new, empty database.
                raise sqlite3.DatabaseError("Existing SQLite database is empty")
        except FileNotFoundError:
            if not allow_create:
                raise
            mode = "rwc"
        connection = sqlite3.connect(f"{self.path.as_uri()}?mode={mode}", uri=True, timeout=5)
        try:
            connection.execute("PRAGMA foreign_keys=ON")
        except BaseException:
            connection.close()
            raise
        return connection

    def open(self) -> None:
        with closing(self._connect(allow_create=True)) as connection:
            mode, = connection.execute("PRAGMA journal_mode=WAL").fetchone()
            if mode.lower() != "wal":
                raise sqlite3.OperationalError("WAL unavailable")
            connection.execute("SELECT count(*) FROM sqlite_schema").fetchone()
        with self._condition:
            self._ready = True

    @contextmanager
    def transaction(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        with self._condition:
            if not self._ready:
                raise RuntimeError("SQLite unavailable")
            self._active += 1
        try:
            with closing(self._connect()) as connection, connection:
                connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                yield connection
        finally:
            with self._condition:
                self._active -= 1
                self._condition.notify_all()

    def probe(self) -> None:
        with self.transaction() as connection:
            connection.execute("SELECT count(*) FROM sqlite_schema").fetchone()

    def close(self) -> None:
        with self._condition:
            self._ready = False
            self._condition.wait_for(lambda: self._active == 0)
