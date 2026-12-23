import { repo, commit, git } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measure, pickCases, rewind } from '../bench/cases.js';
import { openStore, getMeta } from '../src/store.js';

const both = (i) => ({ 'a.ts': `export const alpha = ${i};`, 'b.ts': `import { alpha } from './a';\nexport const b = ${i};` });

test('cases are repeatable, and the two splits share no commit', () => {
  const root = repo(both(0));
  for (let i = 1; i < 30; i++) commit(root, both(i));
  const pick = (split) => pickCases(root, 'HEAD', { seed: 's', split, count: 99 });
  assert.deepEqual(pick('tune'), pick('tune'));
  const tune = new Set(pick('tune').map((c) => c.commit));
  assert.ok(tune.size > 0 && pick('report').length > 0);
  assert.ok(pick('report').every((c) => !tune.has(c.commit)));
  assert.equal(tune.size + pick('report').length, 29); // the first commit has no parent
});

test('the commit being predicted is invisible', async () => {
  const root = repo({ ...both(0), 'c.ts': 'export const c = 0;' });
  for (let i = 1; i < 4; i++) commit(root, both(i));
  const parent = git(root, 'rev-parse', 'HEAD').trim();
  for (let i = 0; i < 4; i++) commit(root, { 'a.ts': `export const alpha = 'later${i}';`, 'c.ts': `export const c = ${i};` });

  rewind(root, { parent });
  const texts = [];
  const rows = await measure(root, { target: 'a.ts', answers: ['c.ts'] }, [1200], (t) => texts.push(t));
  assert.ok(texts.every((t) => !t.includes('later') && !t.includes('c.ts')));
  assert.ok(rows.every((r) => r.recall === 0));
  const db = openStore(root);
  assert.equal(getMeta(db, 'history_head'), parent);
  assert.equal(db.prepare("SELECT count(*) n FROM file_pairs WHERE path_a = 'a.ts' AND path_b = 'c.ts'").get().n, 0);
  db.close();
  const found = await measure(root, { target: 'a.ts', answers: ['b.ts'] }, [1200]);
  assert.ok(found.filter((r) => r.budget === 1200).every((r) => r.recall === 1));
});
