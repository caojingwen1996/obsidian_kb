"""Keep a corpus archive associated with the SQLite database in its backup set."""
import fcntl
import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import uuid4

from app.modules.corpus_text import CorpusError
from app.repositories.sqlite import SQLiteStore


@contextmanager
def bind_archive(sqlite: SQLiteStore, archive: Path) -> Iterator[None]:
    archive.mkdir(parents=True, exist_ok=True)
    if archive.is_symlink():
        raise CorpusError("PATH_NOT_ALLOWED")
    lock = archive / ".binding.lock"
    marker = archive / ".database-id"
    # Hold this lock for the lifespan, including when another database is a backup copy.
    with os.fdopen(os.open(lock, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), "r+b") as file:
        try:
            fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise CorpusError("STORAGE_ERROR") from None
        _check_binding(sqlite, archive, marker, lock)
        yield


def _check_binding(sqlite: SQLiteStore, archive: Path, marker: Path, lock: Path) -> None:
    with sqlite.transaction(write=True) as db:
        db.execute("CREATE TABLE IF NOT EXISTS corpus_binding "
                   "(id INTEGER PRIMARY KEY CHECK(id=1), database_id TEXT NOT NULL, pending_path TEXT)")
        row = db.execute("SELECT database_id, pending_path FROM corpus_binding WHERE id=1").fetchone()
        if marker.is_symlink():
            raise CorpusError("PATH_NOT_ALLOWED")
        if marker.exists():
            if row is None or marker.read_bytes() != row[0].encode("ascii"):
                raise CorpusError("CORPUS_INTEGRITY_ERROR")
            if row[1] is not None:
                db.execute("UPDATE corpus_binding SET pending_path=NULL WHERE id=1")
            return
        # An initialized database must travel with its marked archive even when empty.
        # Only an interrupted first binding may finish creating a missing marker.
        if row and row[1] != str(archive):
            raise CorpusError("CORPUS_INTEGRITY_ERROR")
        if any(entry != lock for entry in archive.iterdir()):
            raise CorpusError("CORPUS_INTEGRITY_ERROR")
        database_id = row[0] if row else uuid4().hex
        if row is None:
            db.execute("INSERT INTO corpus_binding VALUES (1, ?, ?)", (database_id, str(archive)))
    # Commit the DB token first so a failed marker write is safely retryable.
    with NamedTemporaryFile(dir=archive.parent, delete=False, mode="w", encoding="ascii") as tmp:
        temp_path = Path(tmp.name)
        tmp.write(database_id)
    try:
        temp_path.replace(marker)
    finally:
        temp_path.unlink(missing_ok=True)
    with sqlite.transaction(write=True) as db:
        db.execute("UPDATE corpus_binding SET pending_path=NULL WHERE id=1")
