// The SQLite cache. The only module that runs SQL that writes the index.
import { lstatSync, mkdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashText } from './parse.js';

const VERSION = '3';
const SCHEMA = `
  CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
  CREATE TABLE files(id INTEGER PRIMARY KEY, path TEXT UNIQUE, lang TEXT, size INTEGER, mtime TEXT,
    hash TEXT, lines INTEGER, is_test INTEGER, status TEXT);
  CREATE TABLE symbols(id INTEGER PRIMARY KEY, file_id INTEGER, name TEXT, kind TEXT, parent TEXT,
    start_line INTEGER, end_line INTEGER, signature TEXT, exported INTEGER, is_default INTEGER, hash TEXT);
  CREATE INDEX symbols_file ON symbols(file_id);
  CREATE INDEX symbols_name ON symbols(name COLLATE NOCASE);
  CREATE TABLE refs(id INTEGER PRIMARY KEY, file_id INTEGER, from_id INTEGER, name TEXT, qualifier TEXT,
    kind TEXT, line INTEGER, source TEXT);
  CREATE INDEX refs_file ON refs(file_id);
  CREATE INDEX refs_name ON refs(name);
  CREATE INDEX refs_from ON refs(from_id);
  CREATE TABLE symbol_words(word TEXT, symbol_id INTEGER, PRIMARY KEY(word, symbol_id)) WITHOUT ROWID;
  CREATE INDEX symbol_words_symbol ON symbol_words(symbol_id);
  CREATE TABLE file_commits(path TEXT PRIMARY KEY, commits INTEGER) WITHOUT ROWID;
  CREATE TABLE file_pairs(path_a TEXT, path_b TEXT, together INTEGER, PRIMARY KEY(path_a, path_b)) WITHOUT ROWID;
  CREATE INDEX file_pairs_b ON file_pairs(path_b);
  CREATE TABLE shown(session TEXT, symbol_key TEXT, hash TEXT, shown_at INTEGER, PRIMARY KEY(session, symbol_key)) WITHOUT ROWID;
`;

export const cacheDir = () => process.env.WAKEMAP_CACHE || join(homedir(), '.cache', 'wakemap');
export const cachePath = (root) => join(cacheDir(), `${hashText(root)}.db`);

/** Split names like `createHTTPOrder` or `order_items` into lower-case words. */
export function words(text) {
  return text.replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Run `fn` in a write transaction, waiting for any other process to finish. */
export async function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* SQLite already rolled back */ }
    throw error;
  }
}

/** SQLite ignores busy_timeout when several processes switch a new file to WAL, so wait here. */
function useWal(db) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try { return db.exec('PRAGMA journal_mode = WAL'); } catch (error) {
      if (error.errcode !== 5 || Date.now() > deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

function open(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 60000');
    useWal(db);
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec('BEGIN IMMEDIATE; COMMIT'); // fails now, not later, when the file is read-only
    const version = () => db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'meta'").get()
      && db.prepare("SELECT value FROM meta WHERE key = 'version'").get()?.value;
    if (version() !== VERSION) {
      db.exec('BEGIN IMMEDIATE');
      if (version() !== VERSION) { // another process may have just created it
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
        for (const { name } of tables) db.exec(`DROP TABLE "${name}"`);
        db.exec(SCHEMA);
        db.prepare("INSERT INTO meta VALUES('version', ?)").run(VERSION);
      }
      db.exec('COMMIT');
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Open the index for `root`. Agents often run commands in a sandbox that cannot write to the
 * home folder, so fall back to the temporary folder, and then to memory.
 */
export function openStore(root) {
  const temp = join(tmpdir(), `wakemap-${userInfo().uid}`);
  for (const dir of [cacheDir(), temp]) {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      // The temporary folder is shared: never trust one that another user prepared.
      if (dir === temp && process.getuid && lstatSync(dir).uid !== process.getuid()) continue;
      return openFile(join(dir, `${hashText(root)}.db`));
    } catch (error) {
      const blocked = ['EPERM', 'EACCES', 'EROFS', 'ENOENT', 'ENOTDIR'].includes(error.code) || [8, 14].includes(error.errcode & 0xff);
      if (!blocked) throw error; // 8 = read-only, 14 = cannot open
    }
  }
  return open(':memory:');
}

function openFile(file) {
  try {
    return open(file);
  } catch (error) {
    // 11 = corrupt, 26 = not a database. The index is only a cache, so start over.
    if (![11, 26].includes(error.errcode & 0xff)) throw error;
    for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
    return open(file);
  }
}

export const getMeta = (db, key) => db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null;
export const setMeta = (db, key, value) => db.prepare('INSERT OR REPLACE INTO meta VALUES(?, ?)').run(key, value);

export function removeFile(db, id) {
  db.prepare('DELETE FROM symbol_words WHERE symbol_id IN (SELECT id FROM symbols WHERE file_id = ?)').run(id);
  db.prepare('DELETE FROM symbols WHERE file_id = ?').run(id);
  db.prepare('DELETE FROM refs WHERE file_id = ?').run(id);
  db.prepare('DELETE FROM files WHERE id = ?').run(id);
}

export function writer(db) {
  const file = db.prepare('INSERT INTO files(path, lang, size, mtime, hash, lines, is_test, status) VALUES(?,?,?,?,?,?,?,?)');
  const symbol = db.prepare('INSERT INTO symbols(file_id, name, kind, parent, start_line, end_line, signature, exported, is_default, hash) VALUES(?,?,?,?,?,?,?,?,?,?)');
  const word = db.prepare('INSERT INTO symbol_words VALUES(?, ?)');
  const ref = db.prepare('INSERT INTO refs(file_id, from_id, name, qualifier, kind, line, source) VALUES(?,?,?,?,?,?,?)');
  return (f, parsed) => {
    const fileId = file.run(f.path, f.lang, f.size, f.mtime, f.hash, f.lines, f.isTest ? 1 : 0, f.status).lastInsertRowid;
    const ids = parsed.symbols.map((s) => {
      const id = symbol.run(fileId, s.name, s.kind, s.parent, s.start, s.end, s.signature, s.exported ? 1 : 0, s.isDefault ? 1 : 0, s.hash).lastInsertRowid;
      for (const w of new Set(words(`${s.name} ${s.parent ?? ''} ${f.path} ${s.signature}`))) word.run(w, id);
      return id;
    });
    for (const r of parsed.refs) {
      ref.run(fileId, r.from === null ? null : ids[r.from], r.name, r.qualifier, r.kind, r.line, r.source);
    }
  };
}
