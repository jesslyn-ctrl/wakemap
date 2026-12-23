// Learns from git which files tend to change together.
import { git } from './scan.js';
import { getMeta, setMeta, transaction } from './store.js';

const COMMITS = 1500;
const MAX_FILES = 20;
export const MIN_TOGETHER = 3;
export const MIN_CONFIDENCE = 0.5;

const IGNORED = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|go\.sum|poetry\.lock|uv\.lock|Pipfile\.lock|Cargo\.lock|Gemfile\.lock|composer\.lock|gradle\.lockfile)$|\.(png|jpe?g|gif|webp|avif|ico|svg|bmp|pdf|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|zip|gz|tgz|jar|class|so|dylib|dll|exe|wasm|bin|db|sqlite|pyc|min\.js|min\.css|map|snap)$/i;
export const isCounted = (path) => !IGNORED.test(path);

/** @returns {string[][]} the counted files of each usable commit */
export function usableCommits(log) {
  return log.split('\x01').slice(1)
    .map((entry) => [...new Set(entry.split('\0').slice(1).map((p) => p.replace(/^\n/, '')).filter((p) => p && isCounted(p)))])
    .filter((files) => files.length >= 2 && files.length <= MAX_FILES);
}

/** @returns {Promise<{status: 'ok'|'partial'|'unavailable', reason?: string}>} */
export async function loadHistory(db, root) {
  const head = git(root, ['rev-parse', '--verify', '-q', 'HEAD'])?.trim();
  if (!head) {
    const inGit = git(root, ['rev-parse', '--git-dir']) !== null;
    return { status: 'unavailable', reason: inGit ? 'no commits yet' : 'not a git repository' };
  }
  const read = () => (getMeta(db, 'history_head') === head ? JSON.parse(getMeta(db, 'history_state')) : null);
  const cached = read();
  if (cached) return cached;

  const log = git(root, ['log', '--no-merges', '-n', String(COMMITS), '--no-renames', '--no-show-signature', '--name-only', '-z', '--format=tformat:%x01%H']);
  const commits = usableCommits(log ?? '');
  const tracked = new Set((git(root, ['ls-files', '-z']) ?? '').split('\0'));
  const counts = new Map();
  const pairs = new Map();
  for (const all of commits) {
    const files = all.filter((f) => tracked.has(f)).sort();
    files.forEach((a, i) => {
      counts.set(a, (counts.get(a) ?? 0) + 1);
      for (const b of files.slice(i + 1)) pairs.set(`${a}\0${b}`, (pairs.get(`${a}\0${b}`) ?? 0) + 1);
    });
  }
  const shallow = git(root, ['rev-parse', '--is-shallow-repository'])?.trim() === 'true';
  let state = { status: 'ok' };
  if (commits.length < MIN_TOGETHER) state = { status: 'unavailable', reason: shallow ? 'shallow clone' : 'too few commits' };
  else if (shallow) state = { status: 'partial', reason: 'shallow clone' };

  return transaction(db, () => {
    const done = read();
    if (done) return done;
    db.exec('DELETE FROM file_commits; DELETE FROM file_pairs');
    const count = db.prepare('INSERT INTO file_commits VALUES(?, ?)');
    const pair = db.prepare('INSERT INTO file_pairs VALUES(?, ?, ?)');
    for (const [path, n] of counts) count.run(path, n);
    for (const [key, n] of pairs) if (n >= MIN_TOGETHER) pair.run(...key.split('\0'), n);
    setMeta(db, 'history_state', JSON.stringify(state));
    setMeta(db, 'history_head', head);
    return state;
  });
}

/** Files that usually change when `path` does, strongest first. */
export function changesWith(db, path) {
  const total = db.prepare('SELECT commits FROM file_commits WHERE path = ?').get(path)?.commits;
  if (!total) return [];
  return db.prepare(`SELECT CASE WHEN path_a = ? THEN path_b ELSE path_a END AS path, together FROM file_pairs
      WHERE path_a = ? OR path_b = ?`).all(path, path, path)
    .map((r) => ({ ...r, total, confidence: r.together / total }))
    .filter((r) => r.confidence >= MIN_CONFIDENCE)
    .sort((a, b) => b.confidence - a.confidence || b.together - a.together || (a.path < b.path ? -1 : 1));
}
