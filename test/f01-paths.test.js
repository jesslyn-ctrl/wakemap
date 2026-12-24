import { tempDir, write, repo, CLI } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { delimiter, join } from 'node:path';
import { fromRoot } from '../src/cli.js';
import { onPath } from '../src/scan.js';

const brief = (cwd, ...args) => spawnSync(process.execPath, [CLI, 'brief', ...args], { encoding: 'utf8', cwd });

test('Windows line endings do not reach the output', () => {
  const root = repo({ 'a.ts': 'export function one() {\r\n  return 1;\r\n}\r\n' });
  const { stdout } = brief(root, 'one');
  assert.match(stdout, /a\.ts:1-3/);
  assert.ok(!stdout.includes('\r'));
});

test('files can be named with backslashes or a full path', () => {
  const root = repo({ 'src/a.ts': 'export const a = 1;', 'a.ts': 'export const b = 1;' });
  const target = (r) => /^target {2}(\S+?):/.exec(r.stdout)?.[1];
  assert.equal(target(brief(root, 'src\\a.ts')), 'src/a.ts');
  assert.equal(target(brief(root, '.\\src\\a.ts')), 'src/a.ts');
  assert.equal(target(brief(root, join(root, 'src', 'a.ts'))), 'src/a.ts');
  // A full path means that file, even from a folder with one of the same name.
  assert.equal(target(brief(join(root, 'src'), join(root, 'a.ts'))), 'a.ts');
  assert.equal(target(brief(join(root, 'src'), 'a.ts')), 'src/a.ts');
});

test('a full Windows path ignores case and slash direction', () => {
  assert.equal(fromRoot('C:\\Work\\app', 'c:/work/app/src\\A.ts:run', true), '/src/A.ts:run');
  assert.equal(fromRoot('C:\\Work\\app', 'C:\\Work\\apple\\a.ts', true), 'C:\\Work\\apple\\a.ts');
  assert.equal(fromRoot('/work/app', '/Work/app/a.ts', false), '/Work/app/a.ts');
});

test('programs in the current folder are never picked up from the PATH', () => {
  const dir = tempDir();
  write(dir, { 'tool.exe': '' });
  assert.equal(onPath('tool.exe', ['', '.', 'bin', dir].join(delimiter)), join(dir, 'tool.exe'));
  assert.equal(onPath('tool.exe', ['', '.'].join(delimiter)), null);
});
