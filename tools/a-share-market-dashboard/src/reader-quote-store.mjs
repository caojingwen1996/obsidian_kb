// Serialize requests within one reader so an older response cannot replace newer state.
export function createReaderQuoteStore(win, author) {
  const offline = win.location.protocol === 'file:';
  const key = 'daily-reader-quotes-v1:' + author;
  let queue = Promise.resolve();
  let migrated = false;
  let migrationWarning = '';

  function legacy() {
    const rows = JSON.parse(win.localStorage.getItem(key) || '[]');
    if (!Array.isArray(rows) || rows.some(row => !row || ['id','articleId','text'].some(k => typeof row[k] !== 'string'))) {
      throw new Error('旧金句格式无效');
    }
    return rows;
  }

  async function request(article, method, payload, importing = false) {
    const params = new URLSearchParams({author});
    if (article !== null) params.set('article', article);
    const path = '/api/reader-quotes' + (importing ? '/import' : '') + '?' + params;
    const response = await win.fetch(path, {
      method, cache: 'no-store',
      ...(payload === undefined ? {} : {headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload)}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || (importing ? result.processed !== payload.length : !Array.isArray(result.quotes))) throw new Error(result.error || '请确认本地看板服务已更新');
    return result.quotes;
  }

  async function run(article, method, payload) {
    if (offline) {
      let rows = legacy();
      if (method === 'POST' && !rows.some(q => q.articleId === payload.articleId && q.text === payload.text)) rows.push(payload);
      if (method === 'DELETE') rows = rows.filter(q => q.id !== payload);
      if (method !== 'GET') win.localStorage.setItem(key, JSON.stringify(rows));
      return article === null ? rows : rows.filter(q => q.articleId === article);
    }
    if (!migrated) {
      try {
        const rows = legacy();
        if (rows.length) await request(article ?? rows[0].articleId, 'POST', rows, true);
        migrated = true;
        migrationWarning = '';
      } catch {
        migrationWarning = '旧浏览器金句尚未完成导入，原记录已保留。';
      }
    }
    return request(article, method, payload);
  }

  return {
    offline,
    get warning() { return migrationWarning; },
    transact(article, method, payload) {
      const result = queue.then(() => run(article, method, payload));
      queue = result.catch(() => {});
      return result;
    },
  };
}
