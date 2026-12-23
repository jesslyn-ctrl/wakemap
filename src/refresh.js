// Brings the index up to date with the files on disk.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scan, isTest, MAX_BYTES } from './scan.js';
import { parse, hashText } from './parse.js';
import { getMeta, setMeta, removeFile, transaction, writer } from './store.js';

const EMPTY = { symbols: [], refs: [] };

function diff(db, scanned) {
  const known = new Map(db.prepare('SELECT id, path, size, mtime, hash FROM files').all().map((f) => [f.path, f]));
  const changed = [];
  for (const f of scanned) {
    const old = known.get(f.path);
    if (!old || old.size !== f.size || old.mtime !== f.mtime) changed.push({ ...f, old });
    known.delete(f.path);
  }
  return { changed, removed: [...known.values()] };
}

async function load(root, f) {
  if (f.size > MAX_BYTES) return { status: 'skipped', hash: '', lines: 0, parsed: EMPTY };
  let text;
  try { text = readFileSync(join(root, f.path), 'utf8'); } catch { return null; }
  const hash = hashText(text);
  if (f.old?.hash === hash) return { same: true };
  const rows = text.split('\n');
  const lines = rows.length - (rows.at(-1) === '' ? 1 : 0);
  if (rows.some((row) => row.length > 5000)) return { status: 'skipped', hash, lines, parsed: EMPTY };
  try {
    const parsed = await parse(text, f.lang, f.path);
    return { status: parsed.partial ? 'partial' : 'ok', hash, lines, parsed };
  } catch {
    return { status: 'failed', hash, lines, parsed: EMPTY };
  }
}

/** @returns {Promise<{parsed: string[], removed: string[]}>} what this call had to do */
export async function refresh(db, root) {
  const { files, goModules } = scan(root);
  const modules = JSON.stringify(goModules);
  if (getMeta(db, 'go_modules') !== modules) setMeta(db, 'go_modules', modules);

  const pending = diff(db, files);
  if (!pending.changed.length && !pending.removed.length) return { parsed: [], removed: [] };

  return transaction(db, async () => {
    // Look again now that we hold the lock: another process may have done the work.
    const { changed, removed } = diff(db, files);
    const write = writer(db);
    const touch = db.prepare('UPDATE files SET size = ?, mtime = ? WHERE id = ?');
    const done = [];
    for (const f of removed) removeFile(db, f.id);
    for (const f of changed) {
      const result = await load(root, f);
      if (result?.same) { touch.run(f.size, f.mtime, f.old.id); continue; }
      if (f.old) removeFile(db, f.old.id);
      if (!result) continue;
      write({ ...f, ...result, isTest: isTest(f.path) }, result.parsed);
      done.push(f.path);
    }
    return { parsed: done, removed: removed.map((f) => f.path) };
  });
}
