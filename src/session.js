// Remembers which code a conversation has already been shown.
const DAY = 24 * 60 * 60 * 1000;

export function openSession(db, id, { fresh = false, now = Date.now() } = {}) {
  if (!id) return { state: () => 'new', record() {} };
  db.prepare('DELETE FROM shown WHERE shown_at < ?').run(now - DAY);
  if (fresh) db.prepare('DELETE FROM shown WHERE session = ?').run(id);
  const get = db.prepare('SELECT hash FROM shown WHERE session = ? AND symbol_key = ?');
  const put = db.prepare('INSERT OR REPLACE INTO shown VALUES(?, ?, ?, ?)');
  return {
    /** @returns {'new'|'same'|'changed'} */
    state(key, hash) {
      const seen = get.get(id, key);
      if (!seen) return 'new';
      return seen.hash === hash ? 'same' : 'changed';
    },
    record: (key, hash) => { put.run(id, key, hash, now); },
  };
}
