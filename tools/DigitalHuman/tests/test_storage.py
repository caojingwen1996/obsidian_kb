import sqlite3
from concurrent.futures import ThreadPoolExecutor
from threading import Event, get_ident

import pytest
from qdrant_client import QdrantClient, models

from app.core.resources import ResourceBusy, Resources


@pytest.fixture
def paths(tmp_path):
    return tmp_path / "data/test.db", tmp_path / "data/vectors"


def test_transactions_and_vector_persistence(paths):
    with Resources(*paths) as resources:
        assert resources.probe() == {"sqlite": "ready", "qdrant": "ready"}
        with resources.sqlite.transaction() as db:
            assert db.execute("PRAGMA foreign_keys").fetchone()[0] == 1
            assert db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
            assert 0 < db.execute("PRAGMA busy_timeout").fetchone()[0] <= 10000
            db.execute("CREATE TABLE sample(id INTEGER)")
        with pytest.raises(ValueError):
            with resources.sqlite.transaction() as db:
                db.executemany("INSERT INTO sample VALUES (?)", [(1,), (2,)])
                raise ValueError("rollback")
        with resources.sqlite.transaction() as db:
            assert not db.execute("SELECT id FROM sample").fetchall()
            db.execute("INSERT INTO sample VALUES (3)")
        resources.vectors.call(lambda c: c.create_collection(
            "test", vectors_config=models.VectorParams(size=2, distance=models.Distance.COSINE)))
        resources.vectors.call(lambda c: c.upsert("test", [
            models.PointStruct(id=7, vector=[1.0, 0.0], payload={"ok": True})]))
    with Resources(*paths) as reopened:
        with reopened.sqlite.transaction() as db:
            assert db.execute("SELECT id FROM sample").fetchone() == (3,)
        points = reopened.vectors.call(lambda c: c.retrieve("test", [7], with_vectors=True))
        assert points[0].payload == {"ok": True}
        assert points[0].vector == [1.0, 0.0]


def test_sqlite_health_does_not_recreate_deleted_db(paths):
    with Resources(*paths) as r:
        paths[0].unlink()
        assert r.probe()["sqlite"] == "unavailable"
        assert not paths[0].exists()


def test_corruption_is_preserved(paths):
    db, vectors = paths
    vectors.mkdir(parents=True)
    db.write_bytes(b"damaged")
    (vectors / "meta.json").write_bytes(b"damaged")
    with Resources(*paths) as r:
        assert r.probe() == {"sqlite": "unavailable", "qdrant": "unavailable"}
    assert db.read_bytes() == (vectors / "meta.json").read_bytes() == b"damaged"


def test_missing_qdrant_metadata_preserves_existing_contents(paths):
    _, vectors = paths
    vectors.mkdir(parents=True)
    (vectors / "collection").mkdir()
    with Resources(*paths) as r:
        assert r.probe()["qdrant"] == "unavailable"
    assert not (vectors / "meta.json").exists()


def test_sqlite_alias_conflict(paths, tmp_path):
    with Resources(*paths):
        alias = tmp_path / "link.db"
        alias.symlink_to(paths[0])
        with pytest.raises(ResourceBusy) as err, Resources(alias, tmp_path / "other"):
            pytest.fail("lock conflict accepted")
        assert str(tmp_path) not in str(err.value)
        assert not (tmp_path / "other").exists()


def test_external_qdrant_lock_releases_partial_open(paths):
    external_client = QdrantClient(path=str(paths[1]))
    try:
        with pytest.raises(ResourceBusy) as err, Resources(*paths):
            pytest.fail("lock conflict accepted")
        assert str(paths[1]) not in str(err.value)
        with Resources(paths[0], paths[1].with_name("alternative")) as r:
            assert r.probe()["sqlite"] == "ready"
        assert external_client.get_collections().collections == []
    finally:
        external_client.close()
    with Resources(*paths) as r:
        assert r.probe()["qdrant"] == "ready"


def test_single_vector_worker(paths):
    with Resources(*paths) as r, ThreadPoolExecutor(max_workers=4) as pool:
        threads = list(pool.map(lambda _: r.vectors.call(lambda c: get_ident()), range(12)))
        assert len(set(threads)) == 1
        assert threads[0] != get_ident()


def test_close_waits_for_transaction(paths):
    started, finish = Event(), Event()
    with ThreadPoolExecutor(max_workers=2) as pool:
        r = Resources(*paths).__enter__()

        def transaction():
            with r.sqlite.transaction() as db:
                started.set()
                assert finish.wait(5)
                db.execute("CREATE TABLE committed(id INTEGER)")

        writer = pool.submit(transaction)
        assert started.wait(3)
        closer = pool.submit(r.__exit__, None, None, None)
        try:
            with pytest.raises(TimeoutError):
                closer.result(timeout=0.1)
        finally:
            finish.set()
        writer.result()
        closer.result()
    with Resources(*paths) as r:
        with r.sqlite.transaction() as db:
            assert db.execute("SELECT * FROM committed").fetchall() == []


@pytest.mark.parametrize("damage", ["removed", "truncated"])
def test_incomplete_collection_is_not_recreated(paths, damage):
    with Resources(*paths) as resources:
        resources.vectors.call(lambda c: c.create_collection(
            "example", vectors_config=models.VectorParams(size=2, distance=models.Distance.DOT)))
    database = paths[1] / "collection/example/storage.sqlite"
    if damage == "removed":
        database.unlink()
    else:
        database.write_bytes(b"")
    with Resources(*paths) as resources:
        assert resources.probe()["qdrant"] == "unavailable"
    if damage == "removed":
        assert not database.exists()
    else:
        assert database.read_bytes() == b""


@pytest.mark.parametrize("damage", ["removed", "changed_list"])
def test_running_store_checks_vector_metadata(paths, damage):
    metadata = paths[1] / "meta.json"
    with Resources(*paths) as resources:
        resources.vectors.call(lambda c: c.create_collection(
            "sample", vectors_config=models.VectorParams(size=2, distance=models.Distance.DOT)))
        original = metadata.read_bytes()
        if damage == "removed":
            metadata.unlink()
        else:
            metadata.write_bytes(b'{"collections": {}, "aliases": {}}')
        assert resources.probe() == {"sqlite": "ready", "qdrant": "unavailable"}
        metadata.write_bytes(original)
        assert resources.probe()["qdrant"] == "ready"


def test_truncated_sqlite_stays_unavailable_across_restart(paths):
    database, _ = paths
    with Resources(*paths) as resources:
        with resources.sqlite.transaction() as db:
            db.execute("CREATE TABLE original(id INTEGER)")
        database.write_bytes(b"")
        assert resources.probe()["sqlite"] == "unavailable"
        with pytest.raises(sqlite3.DatabaseError, match="SQLite"):
            with resources.sqlite.transaction():
                pytest.fail("truncated file opened for writing")
        assert database.read_bytes() == b""
    with Resources(*paths) as resources:
        assert resources.probe() == {"sqlite": "unavailable", "qdrant": "ready"}
    assert database.read_bytes() == b""


def test_orphaned_collection_downgrades_without_deleting_data(paths):
    metadata = paths[1] / "meta.json"
    with Resources(*paths) as resources:
        resources.vectors.call(lambda c: c.create_collection(
            "original", vectors_config=models.VectorParams(size=2, distance=models.Distance.DOT)))
        resources.vectors.call(lambda c: c.upsert(
            "original", [models.PointStruct(id=5, vector=[1.0, 0.0])]))
    database = paths[1] / "collection/original/storage.sqlite"
    original = metadata.read_bytes()
    before = database.read_bytes()
    metadata.write_bytes(b'{"collections": {}, "aliases": {}}')
    with Resources(*paths) as resources:
        assert resources.probe()["qdrant"] == "unavailable"
    assert before == database.read_bytes()
    metadata.write_bytes(original)
    with Resources(*paths) as resources:
        assert resources.vectors.call(lambda c: c.retrieve("original", [5]))[0].id == 5
