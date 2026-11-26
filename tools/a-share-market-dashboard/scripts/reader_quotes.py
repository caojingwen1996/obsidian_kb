"""Transactional storage for the two daily readers. One connection per request."""
from contextlib import closing
from datetime import datetime
import sqlite3
from uuid import UUID


SCHEMA = (
    """CREATE TABLE IF NOT EXISTS articles (
        id INTEGER PRIMARY KEY, author TEXT NOT NULL, archive_key TEXT NOT NULL,
        title TEXT NOT NULL, publisher TEXT NOT NULL, source_url TEXT NOT NULL,
        UNIQUE(author, archive_key))""",
    """CREATE TABLE IF NOT EXISTS quotes (
        id TEXT PRIMARY KEY NOT NULL, article_id INTEGER NOT NULL REFERENCES articles(id),
        text TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(article_id, text))""",
    """CREATE TABLE IF NOT EXISTS imported_quotes (
        author TEXT NOT NULL, legacy_id TEXT NOT NULL, PRIMARY KEY(author, legacy_id))""",
)


def checked_text(value, name):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f'金句缺少有效的 {name}')
    return value


def save_quote(db, author, record, importing):
    if not isinstance(record, dict):
        raise ValueError('金句格式无效')
    quote_id = str(UUID(checked_text(record.get('id'), 'id')))
    article, title, text, created = (checked_text(record.get(k), k)
                                    for k in ('articleId', 'title', 'text', 'createdAt'))
    datetime.fromisoformat(created.replace('Z', '+00:00'))
    publisher, source = record.get('publisher', ''), record.get('sourceUrl', '')
    if not isinstance(publisher, str) or not isinstance(source, str):
        raise ValueError('来源字段无效')
    if importing:
        inserted = db.execute('INSERT INTO imported_quotes VALUES (?,?) ON CONFLICT DO NOTHING',
                              (author, quote_id)).rowcount
        if not inserted:
            return
    db.execute('''INSERT INTO articles(author, archive_key, title, publisher, source_url)
                  VALUES (?,?,?,?,?) ON CONFLICT(author, archive_key) DO NOTHING''',
               (author, article, title, publisher, source))
    article_id, = db.execute('SELECT id FROM articles WHERE author=? AND archive_key=?',
                             (author, article)).fetchone()
    db.execute('''INSERT INTO quotes VALUES (?,?,?,?)
                  ON CONFLICT(article_id, text) DO NOTHING''', (quote_id, article_id, text, created))


def query(path, author, operation='list', payload=None, article_key=None):
    if author not in ('bbxm', 'laomujiang'):
        raise ValueError('未知作者')
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        with db:
            version = db.execute('PRAGMA user_version').fetchone()[0]
            if version not in (0, 1):
                raise RuntimeError('金句数据库版本不兼容')
            if not version:
                db.execute('BEGIN IMMEDIATE')
                for statement in SCHEMA:
                    db.execute(statement)
                db.execute('PRAGMA user_version=1')
            if operation == 'add':
                save_quote(db, author, payload, False)
            elif operation == 'import':
                if not isinstance(payload, list):
                    raise ValueError('旧金句格式无效')
                for record in payload:
                    save_quote(db, author, record, True)
            elif operation == 'remove':
                sql = 'DELETE FROM quotes WHERE id=? AND article_id IN (SELECT id FROM articles WHERE author=?'
                params = (str(UUID(checked_text(payload, 'id'))), author)
                if article_key is not None:
                    sql += ' AND archive_key=?'
                    params += (article_key,)
                db.execute(sql + ')', params)
            elif operation != 'list':
                raise ValueError('未知操作')
            if operation == 'import' and article_key is not None:
                return {'processed': len(payload)}
            clause = ' AND a.archive_key=?' if article_key is not None else ''
            params = (author, article_key) if article_key is not None else (author,)
            rows = db.execute('''SELECT q.id, a.archive_key AS articleId, a.title,
                                  a.publisher, a.source_url AS sourceUrl, q.text, q.created_at AS createdAt
                                  FROM articles a JOIN quotes q ON q.article_id=a.id
                                  WHERE a.author=?''' + clause + ' ORDER BY q.created_at, q.id', params)
            return {'quotes': [dict(row) for row in rows]}
