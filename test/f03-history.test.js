import { repo, tempDir, commit, write, git, ODD_NAME } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, getMeta } from '../src/store.js';
import { loadHistory, changesWith, isCounted } from '../src/history.js';

const change = (root, i, ...paths) => commit(root, Object.fromEntries(paths.map((p) => [p, `v${i}`])));
const list = (db, path) => changesWith(db, path).map((r) => `${r.path} ${r.together}/${r.total}`);

test('pairs and confidence, in both directions', async () => {
  const root = repo();
  for (let i = 0; i < 4; i++) change(root, i, 'model.go', 'migration.sql', 'go.sum');
  for (let i = 4; i < 10; i++) change(root, i, 'model.go', `other${i}.go`);
  const db = openStore(root);
  assert.deepEqual(await loadHistory(db, root), { status: 'ok' });
  assert.deepEqual(list(db, 'migration.sql'), ['model.go 4/4']); // the lockfile is not counted
  assert.deepEqual(list(db, 'model.go'), []); // 4 of 10 is below one half
  db.close();
});

test('bulk commits have no effect', async () => {
  const root = repo();
  const many = Array.from({ length: 21 }, (_, i) => `f${i}.ts`);
  for (let i = 0; i < 4; i++) change(root, i, ...many);
  for (let i = 5; i < 9; i++) change(root, i, 'x.ts', 'y.ts');
  const db = openStore(root);
  await loadHistory(db, root);
  assert.deepEqual(list(db, 'f0.ts'), []);
  assert.deepEqual(list(db, 'x.ts'), ['y.ts 4/4']);
  db.close();
});

test('history is read again only when HEAD moves', async () => {
  const root = repo();
  for (let i = 0; i < 3; i++) change(root, i, 'a.ts', 'b.ts');
  const db = openStore(root);
  await loadHistory(db, root);
  db.exec("UPDATE file_pairs SET together = 99, path_b = 'b.ts'");
  await loadHistory(db, root);
  assert.equal(db.prepare('SELECT together FROM file_pairs').get().together, 99); // untouched
  change(root, 3, 'a.ts', 'b.ts');
  await loadHistory(db, root);
  assert.deepEqual(list(db, 'a.ts'), ['b.ts 4/4']);
  assert.equal(getMeta(db, 'history_head'), git(root, 'rev-parse', 'HEAD').trim());
  db.close();
});

test('missing history is explained', async () => {
  const plain = tempDir();
  write(plain, { 'a.ts': '' });
  const cases = [[plain, 'not a git repository'], [repo(), 'no commits yet'], [repo({ 'a.ts': '1', 'b.ts': '1' }), 'too few commits']];
  for (const [root, reason] of cases) {
    const db = openStore(root);
    assert.deepEqual(await loadHistory(db, root), { status: 'unavailable', reason });
    db.close();
  }
});

test('a shallow clone is partial', async () => {
  const root = repo();
  for (let i = 0; i < 8; i++) change(root, i, 'a.ts', 'b.ts');
  const clone = tempDir();
  git(clone, 'clone', '-q', '--depth', '5', `file://${root}`, '.');
  const db = openStore(clone);
  assert.deepEqual(await loadHistory(db, clone), { status: 'partial', reason: 'shallow clone' });
  assert.deepEqual(list(db, 'a.ts'), ['b.ts 5/5']);
  db.close();
});

test('renamed files are dropped and unusual names survive', async () => {
  const root = repo();
  const odd = ODD_NAME;
  for (let i = 0; i < 3; i++) change(root, i, 'a.ts', 'old.ts', odd);
  git(root, 'mv', 'old.ts', 'new.ts');
  git(root, 'commit', '-qm', 'rename');
  const db = openStore(root);
  await loadHistory(db, root);
  assert.deepEqual(list(db, 'a.ts'), [`${odd} 3/3`]);
  db.close();
});

test('which files count', () => {
  for (const p of ['a.go', 'x/schema.sql', 'api.graphqls', 'ci.yml', 'README.md']) assert.ok(isCounted(p), p);
  for (const p of ['package-lock.json', 'web/yarn.lock', 'go.sum', 'logo.svg', 'a.min.js', 'font.woff2']) assert.ok(!isCounted(p), p);
});
