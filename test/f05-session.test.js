import { repo, write, CLI } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { openStore } from '../src/store.js';

const run = (root, ...args) => spawnSync(process.execPath, [CLI, '-C', root, 'brief', ...args], { encoding: 'utf8' }).stdout;
const one = 'export function one() {\n  return 1;\n}\n';
const two = 'export function two() {\n  return 2;\n}\n';
const POINTER = /^shown earlier, unchanged: a\.ts:(\d+-\d+) {2}one {2}\(--fresh to show again\)$/m;

test('shown code becomes a pointer until it changes', () => {
  const root = repo({ 'a.ts': one + two });
  assert.match(run(root, 'one', '--session', 's'), /return 1/);
  const second = run(root, 'one', '--session', 's');
  assert.match(second, POINTER);
  assert.doesNotMatch(second, /return 1/);

  write(root, { 'a.ts': `// moved\n${one}${two.replace('2;', '22;')}` }); // elsewhere in the file
  assert.equal(POINTER.exec(run(root, 'one', '--session', 's'))[1], '2-4');

  write(root, { 'a.ts': one.replace('1;', '11;') + two });
  const changed = run(root, 'one', '--session', 's');
  assert.match(changed, /changed since last shown/);
  assert.match(changed, /return 11/);
  assert.match(run(root, 'one', '--session', 's'), POINTER);
});

test('sessions are separate, and no session means no memory', () => {
  const root = repo({ 'a.ts': one });
  run(root, 'one', '--session', 'x');
  assert.match(run(root, 'one', '--session', 'y'), /return 1/);
  assert.match(run(root, 'one'), /return 1/);
  assert.match(run(root, 'one'), /return 1/);
});

test('--fresh resets only its own session', () => {
  const root = repo({ 'a.ts': one });
  run(root, 'one', '--session', 'x');
  run(root, 'one', '--session', 'y');
  assert.match(run(root, 'one', '--session', 'x', '--fresh'), /return 1/);
  assert.match(run(root, 'one', '--session', 'x'), POINTER);
  assert.match(run(root, 'one', '--session', 'y'), POINTER);
});

test('entries expire after 24 hours', () => {
  const root = repo({ 'a.ts': one });
  run(root, 'one', '--session', 's');
  const db = openStore(root);
  db.prepare('UPDATE shown SET shown_at = ?').run(Date.now() - 24 * 3600 * 1000 - 1000);
  db.close();
  assert.match(run(root, 'one', '--session', 's'), /return 1/);
});

test('code that was too long to show is not remembered as shown', () => {
  const root = repo({ 'a.ts': `export function one() {\n${'  step();\n'.repeat(1000)}}\n` });
  run(root, 'one', '--session', 's');
  assert.match(run(root, 'one', '--session', 's'), /too long to show/);
});

test('code shown beside a target counts as shown', () => {
  const root = repo({ 'a.ts': "import { two } from './b';\nexport function one() { return two(); }\n", 'b.ts': 'export function two() {\n  return 2;\n}\n' });
  assert.match(run(root, 'one', '--session', 's'), /return 2/);
  const again = run(root, 'two', '--session', 's');
  assert.match(again, /shown earlier, unchanged: b\.ts:1-3/);
  assert.doesNotMatch(again, /return 2/);
});
