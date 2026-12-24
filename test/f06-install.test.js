import { tempDir, write, repo, CLI } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const CLAUDE = '.claude/skills/wakemap/SKILL.md';
const SHARED = '.agents/skills/wakemap/SKILL.md';
const skill = readFileSync(new URL('../skills/wakemap/SKILL.md', import.meta.url), 'utf8');

function homeWith(...tools) {
  const home = tempDir();
  for (const t of tools) write(home, { [`${t}/settings`]: 'mine' });
  return home;
}

const runWith = (extra, home, ...args) => {
  const env = { ...process.env, HOME: home, USERPROFILE: home, WAKEMAP_CACHE: join(home, 'cache'), PATH: home, ...extra };
  delete env.CLAUDE_CONFIG_DIR;
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const run = (home, ...args) => runWith({ PATH: process.env.PATH }, home, ...args);
const tree = (home) => readdirSync(home, { recursive: true }).sort();

test('install then uninstall leaves the home folder as it was', () => {
  const home = homeWith('.claude', '.codex');
  const before = tree(home);
  assert.equal(run(home, 'install', '--yes').code, 0);
  assert.ok(existsSync(join(home, CLAUDE)) && existsSync(join(home, SHARED)));
  assert.equal(run(home, 'uninstall', '--yes').code, 0);
  assert.deepEqual(tree(home), before);
});

test('only the tools that are present are touched', () => {
  const home = homeWith('.gemini');
  assert.match(run(home, 'install', '--yes').out, /Gemini CLI/);
  assert.deepEqual([existsSync(join(home, SHARED)), existsSync(join(home, '.claude'))], [true, false]);
  assert.equal(run(homeWith(), 'install', '--yes').code, 1);
});

test('nothing is written without consent', () => {
  const home = homeWith('.claude');
  const before = tree(home);
  const silent = run(home, 'install');
  assert.deepEqual([silent.code, tree(home)], [2, before]);
  assert.match(silent.out, /will add .*wakemap/);
  assert.deepEqual([run(home, 'install', '--dry-run').code, tree(home)], [0, before]);
  assert.match(run(home, 'install', '--agents-md').out, /wakemap brief/);
  assert.deepEqual(tree(home), before);
});

test('a second install changes nothing, and an old version is updated', () => {
  const home = homeWith('.claude');
  run(home, 'install', '--yes');
  const file = join(home, CLAUDE);
  const first = readFileSync(file, 'utf8');
  assert.match(run(home, 'install').out, /up to date/);
  // An untouched file from an older release carries a valid signature for its own text.
  writeFileSync(file, 'old\n<!-- installed by wakemap c00dbbc9dadfbe1e -->\n');
  assert.match(run(home, 'install', '--yes').out, /will update/);
  assert.equal(readFileSync(file, 'utf8'), first);
});

test('edited files survive both commands', () => {
  const home = homeWith('.claude');
  run(home, 'install', '--yes');
  const file = join(home, CLAUDE);
  const edited = readFileSync(file, 'utf8').replace('# Wakemap', '# My notes');
  writeFileSync(file, edited);
  assert.match(run(home, 'install', '--yes').out, /left alone/);
  assert.match(run(home, 'uninstall', '--yes').out, /left alone/);
  assert.equal(readFileSync(file, 'utf8'), edited);
});

test('--cache removes index files and nothing else', () => {
  const home = homeWith('.claude');
  run(home, '-C', repo({ 'a.ts': 'const a = 1' }), 'find', 'a');
  write(home, { 'cache/notes.txt': 'mine' });
  assert.ok(readdirSync(join(home, 'cache')).length > 1);
  run(home, 'uninstall', '--yes', '--cache');
  assert.deepEqual(readdirSync(join(home, 'cache')), ['notes.txt']);
});

test('the skill is short, and its versions agree', () => {
  assert.ok(skill.split('\n').length < 60);
  assert.match(skill, /^---\nname: wakemap\ndescription: .{50,1024}\n---\n/);
  const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
  assert.equal(json('../.claude-plugin/plugin.json').version, json('../package.json').version);
});

const APP = '.claude/skills/wakemap/app';

test('the installed skill runs its own copy, with nothing on the PATH', () => {
  const home = homeWith('.claude');
  run(home, 'install', '--yes');
  const text = readFileSync(join(home, CLAUDE), 'utf8');
  assert.doesNotMatch(text, /(`|^ {4})wakemap (brief|find|why)/m);
  const [, copy] = /^ {4}node "(.+?)" brief/m.exec(text);
  assert.ok(!copy.includes('\\'));
  const root = repo({ 'src/a.ts': 'export function hello() {}' });
  const r = spawnSync(process.execPath, [copy, '-C', root, 'brief', 'hello'], { encoding: 'utf8' });
  assert.match(r.stdout, /^target {2}src\/a\.ts:1-1/);
  const again = spawnSync(process.execPath, [copy, 'install', '--yes'], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } });
  assert.deepEqual([again.status, /npx/.test(again.stderr)], [1, true]);
});

test('a damaged copy is repaired, and an edited one is left alone', () => {
  const home = homeWith('.claude');
  run(home, 'install', '--yes');
  const file = join(home, APP, 'src/scan.js');
  rmSync(file);
  assert.match(run(home, 'install', '--yes').out, /will update/);
  assert.match(run(home, 'install').out, /up to date/);
  writeFileSync(file, '// mine');
  assert.match(run(home, 'install', '--yes').out, /left alone/);
  assert.match(run(home, 'uninstall', '--yes').out, /left alone/);
  assert.equal(readFileSync(file, 'utf8'), '// mine');
});

test('files added next to the program survive uninstall', () => {
  const home = homeWith('.claude');
  run(home, 'install', '--yes');
  write(home, { [`${APP}/src/notes.txt`]: 'mine' });
  run(home, 'uninstall', '--yes');
  assert.deepEqual(tree(join(home, APP)), ['src', join('src', 'notes.txt')]);
});

test('the snippet uses whichever command will work', () => {
  const home = homeWith('.claude');
  const none = runWith({}, home, 'install', '--agents-md');
  assert.match(none.out, /`wakemap brief/);
  assert.match(none.err, /npm install -g/);
  run(home, 'install', '--yes');
  const npx = join(home, 'node_modules', '.bin');
  write(home, { 'node_modules/.bin/wakemap': '', 'global/wakemap': '' });
  const viaNpx = runWith({ PATH: npx }, home, 'install', '--agents-md');
  assert.match(viaNpx.out, /`node ".*app\/bin\/wakemap" brief/);
  assert.match(viaNpx.err, /this computer/);
  const global = runWith({ PATH: [npx, join(home, 'global')].join(delimiter) }, home, 'install', '--agents-md');
  assert.match(global.out, /`wakemap brief/);
});
