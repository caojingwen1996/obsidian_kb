from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
import sqlite3
import unittest

from scripts.reader_quotes import query


class ReaderQuoteTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'test.db'
        self.q = dict(id=str(uuid4()), articleId='归档文章', title='标题', text='第一句',
                      publisher='作者', sourceUrl='链接', createdAt='2026-11-23T01:23:45.678Z')

    def run_op(self, op='list', payload=None, author='bbxm'):
        return query(self.path, author, op, payload)['quotes']

    def test_migration_rollback_retry_and_deleted_records(self):
        with self.assertRaises(ValueError):
            self.run_op('import', [self.q, {}])
        self.assertEqual(self.run_op(), [])
        self.assertEqual(self.run_op('import', [self.q]*2), [self.q])
        self.run_op('remove', self.q['id'], 'laomujiang')
        self.assertEqual(self.run_op(), [self.q])
        self.run_op('remove', self.q['id'])
        self.assertEqual(self.run_op('import', [self.q]), [])

    def test_concurrent_inserts_uniqueness_and_isolation(self):
        def save(i):
            self.run_op('add', dict(self.q, id=str(uuid4()), text=str(i%4)))
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(save, range(16)))
        self.assertEqual(len(self.run_op()),4)
        self.assertEqual(len(self.run_op('add', self.q, 'laomujiang')),1)
        self.assertEqual(len(self.run_op('add', dict(self.q,id=str(uuid4()),articleId='其他',text='0'))),5)
        with sqlite3.connect(self.path) as db:
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(),[])
            self.assertEqual(db.execute('SELECT count(*) FROM articles').fetchone()[0],3)

    def test_article_scope_for_reads_and_deletes(self):
        self.run_op('add', self.q)
        self.assertEqual(query(self.path, 'bbxm', article_key='其他')['quotes'], [])
        query(self.path, 'bbxm', 'remove', self.q['id'], article_key='其他')
        self.assertEqual(query(self.path, 'bbxm', article_key='归档文章')['quotes'], [self.q])

    def test_id_collision_rolls_back_batch(self):
        self.run_op('add', self.q)
        with self.assertRaises(sqlite3.IntegrityError):
            self.run_op('import', [dict(self.q,id=str(uuid4()),text='新句'),dict(self.q,text='冲突')])
        self.assertEqual(self.run_op(),[self.q])
