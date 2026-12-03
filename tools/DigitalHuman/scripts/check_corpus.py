"""停止服务后以只读方式核对 F01 已登记的版本和归档目录。"""
import argparse
import fcntl
import json
import os
import sqlite3
import sys
from contextlib import closing, contextmanager
from pathlib import Path

from app.core.config import ConfigurationError, load_settings
from app.modules.corpus_text import CorpusError
from app.repositories.corpus import CorpusRepository


class ReadOnlyDatabase:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def transaction(self, *, write=False):
        if write:
            raise sqlite3.OperationalError("read-only audit")
        with closing(sqlite3.connect(self.path.as_uri() + "?mode=ro", uri=True)) as db:
            db.execute("BEGIN")
            yield db


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=Path(os.environ.get("DH_CONFIG", "config.yaml")))
    args = parser.parse_args()
    try:
        settings = load_settings(args.config)
        db = ReadOnlyDatabase(settings.sqlite_path)
        with (settings.archive / ".binding.lock").open("rb") as lock:
            fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
            with db.transaction() as connection:
                owner = connection.execute("SELECT database_id FROM corpus_binding WHERE id=1").fetchone()
            if not owner or (settings.archive / ".database-id").read_bytes() != owner[0].encode("ascii"):
                raise CorpusError("CORPUS_INTEGRITY_ERROR")
            report = CorpusRepository(db, settings.archive, settings.persona_id, settings.author).audit()
    except BlockingIOError:
        print("语料归档正在使用，请停止服务后重试。", file=sys.stderr)
        return 2
    except (ConfigurationError, CorpusError, OSError, sqlite3.Error):
        print("无法核验指定的配置、数据库与归档，请检查备份是否配套。", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(bool(report["corrupt_versions"] or report["unregistered_paths"]))


if __name__ == "__main__":
    sys.exit(main())
