import './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, rmSync, writeFileSync, symlinkSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { repo, tempDir, write, git, CLI } from './helpers.js';
import { parse } from '../src/parse.js';
import { openStore, cachePath, words } from '../src/store.js';
import { refresh } from '../src/refresh.js';
import { isTest } from '../src/scan.js';

const symbols = (r) => r.symbols.map((s) => `${s.kind} ${s.parent ? `${s.parent}.` : ''}${s.name} ${s.start}-${s.end}${s.exported ? ' exported' : ''}`);
const refs = (r) => r.refs.map((x) => `${r.symbols[x.from]?.name ?? '-'} ${x.kind} ${x.qualifier ? `${x.qualifier}.` : ''}${x.name}${x.source ? ` from ${x.source}` : ''}`);

test('TypeScript: symbols, ranges and references', async () => {
  const r = await parse(`import Base, { a as b } from './x';
import * as ns from './n';
export interface Shape extends Other { area(): number }
export type Id = Shape;
export class Box extends Base {
  constructor() { super(); }
  size(s: Shape) {
    this.grow();
    return ns.z(b);
  }
  grow = () => 1;
}
export const make = () => {
  return new Box();
};
const view = () => <Box />;
export { view };
export default make;
`, 'tsx');
  assert.deepEqual(symbols(r), [
    'interface Shape 3-3 exported', 'type Id 4-4 exported', 'class Box 5-12 exported',
    'method Box.constructor 6-6', 'method Box.size 7-10', 'method Box.grow 11-11',
    'function make 13-15 exported', 'function view 16-16 exported',
  ]);
  assert.equal(r.symbols.find((s) => s.name === 'make').isDefault, true);
  assert.deepEqual(refs(r), [
    '- import default from ./x', '- import a from ./x', '- import * from ./n',
    'Id type Shape', 'Box inherit default from ./x', 'size type Shape', 'size call this.grow',
    'size call z from ./n', 'size use a from ./x', 'make call Box', 'view call Box',
  ]);
});

test('JavaScript: CommonJS imports', async () => {
  const r = await parse(`const db = require('./db');
const { save, load: read } = require('./store');
function run() { db.open(); read(save); }
module.exports = { run };
`, 'javascript');
  assert.deepEqual(symbols(r), ['function run 3-3']);
  assert.deepEqual(refs(r), [
    '- import * from ./db', '- import save from ./store', '- import load from ./store',
    'run call open from ./db', 'run call load from ./store', 'run use save from ./store', '- use run',
  ]);
});

test('JavaScript: assigned functions count, variables inside callbacks do not', async () => {
  const r = await parse(`exports.open = function () { check(); };
res.send = function send(body) { return this.end(body); };
App.prototype.use = () => {};
describe('x', () => { const app = make(); class Local {} });
`, 'javascript');
  assert.deepEqual(symbols(r), ['function open 1-1 exported', 'method res.send 2-2', 'method App.use 3-3']);
});

test('Go: symbols, ranges and references', async () => {
  const r = await parse(`package p

import store "example.com/app/store"

type Service struct {
	Base
	repo store.Repo
}

func (s *Service) Save(in Input) error {
	s.check()
	return s.repo.Put(in)
}

func New() *Service {
	router.Handle("/", h.Create)
	return &Service{}
}

const Max = 3
`, 'go');
  assert.deepEqual(symbols(r), [
    'struct Service 5-8 exported', 'method Service.Save 10-13 exported',
    'function New 15-18 exported', 'const Max 20-20 exported',
  ]);
  assert.deepEqual(refs(r), [
    '- import * from example.com/app/store', 'Service inherit Base', 'Service type Base',
    'Service type Repo from example.com/app/store', 'Save type Input', 'Save call this.check',
    'Save call :Repo.Put from example.com/app/store', 'New type Service', 'New call router.Handle', 'New use h.Create',
  ]);
});

test('Python: symbols, ranges and references', async () => {
  const r = await parse(`from .models import Order as O
import app.db as db

LIMIT = 3

@register
class Service(O):
    @property
    def total(self) -> O:
        return self.add(db.query())

def run():
    def inner():
        pass
    return Service()
`, 'python');
  assert.deepEqual(symbols(r), [
    'const LIMIT 4-4 exported', 'class Service 6-10 exported', 'method Service.total 8-10 exported',
    'function run 12-15 exported',
  ]);
  assert.deepEqual(refs(r), [
    '- import Order from .models', '- import * from app.db', 'Service inherit Order from .models',
    'total type Order from .models', 'total call this.add', 'total call query from app.db', 'run call Service',
  ]);
});

test('Java: symbols, ranges and references', async () => {
  const r = await parse(`package a.b;
import c.d.Repo;
public class Service extends Base implements Api {
  public static final int MAX = 3;
  public Service() {}
  public void save(Order o) {
    check();
    repo.put(new Row());
  }
}
`, 'java');
  assert.deepEqual(symbols(r), [
    'class Service 3-10 exported', 'const Service.MAX 4-4 exported',
    'constructor Service.Service 5-5 exported', 'method Service.save 6-9 exported',
  ]);
  assert.deepEqual(refs(r), [
    '- import Repo from c.d', 'Service inherit Base', 'Service inherit Api', 'save type Order',
    'save call check', 'save call repo.put', 'save call Row', 'save type Row',
  ]);
});

test('a syntax error keeps the symbols that parsed', async () => {
  const r = await parse('export function good() {}\nexport function bad( {\n', 'typescript');
  assert.equal(r.partial, true);
  assert.ok(r.symbols.some((s) => s.name === 'good'));
});

test('tests are recognised by path', () => {
  for (const p of ['a.test.ts', 'x/b.spec.js', '__tests__/a.ts', 'a/b_test.go', 'test_a.py', 'a_test.py', 'OrderTest.java', 'src/test/java/A.java', 'test/res.send.js', 'tests/helpers.py']) assert.ok(isTest(p), p);
  for (const p of ['src/latest.ts', 'contest.py', 'a/testing.go']) assert.ok(!isTest(p), p);
});

test('names split into words', () => {
  assert.deepEqual(words('createHTTPOrder order_items v2Api'), ['create', 'http', 'order', 'order', 'items', 'v2', 'api']);
});

const paths = (db) => db.prepare('SELECT path FROM files ORDER BY path').all().map((f) => f.path);

test('only changed files are parsed again; deleted and renamed files leave', async () => {
  const root = repo({ 'a.ts': 'export const a = 1;', 'b.ts': 'export const b = 1;', 'c.ts': 'export const c = 1;' });
  const db = openStore(root);
  assert.equal((await refresh(db, root)).parsed.length, 3);
  assert.deepEqual(await refresh(db, root), { parsed: [], removed: [] });

  write(root, { 'a.ts': 'export const renamed = 1;' });
  assert.deepEqual((await refresh(db, root)).parsed, ['a.ts']);

  writeFileSync(join(root, 'b.ts'), 'export const b = 1;'); // new time, same content
  assert.deepEqual((await refresh(db, root)).parsed, []);

  rmSync(join(root, 'b.ts'));
  git(root, 'mv', 'c.ts', 'd.ts');
  const last = await refresh(db, root);
  assert.deepEqual([last.parsed, last.removed.sort()], [['d.ts'], ['b.ts', 'c.ts']]);
  assert.deepEqual(db.prepare('SELECT name FROM symbols ORDER BY name').all().map((s) => s.name), ['c', 'renamed']);
  assert.equal(db.prepare('SELECT count(DISTINCT symbol_id) n FROM symbol_words').get().n, 2);
  db.close();
});

test('ignored, oversized, minified and linked files are left out', async () => {
  const root = repo({ '.gitignore': 'secret.ts\n', 'secret.ts': 'export const s = 1;', 'ok.ts': 'export const ok = 1;', 'min.js': `var a="${'x'.repeat(5001)}";`, 'big.js': 'var a = 1;\n'.repeat(60000) });
  symlinkSync(join(root, 'ok.ts'), join(root, 'link.ts'));
  write(root, { 'untracked.ts': 'export const u = 1;' });
  const db = openStore(root);
  await refresh(db, root);
  assert.deepEqual(paths(db), ['big.js', 'min.js', 'ok.ts', 'untracked.ts']);
  assert.deepEqual(db.prepare('SELECT name FROM symbols ORDER BY name').all().map((s) => s.name), ['ok', 'u']);
  assert.equal(db.prepare("SELECT count(*) n FROM files WHERE status = 'skipped'").get().n, 2);
  db.close();
});

test('outside git, generated folders are skipped', async () => {
  const root = tempDir();
  write(root, { 'a.py': 'A = 1', 'node_modules/x/i.js': 'var a', '.venv/b.py': 'B = 1', 'sub/dist/c.js': 'var c' });
  const db = openStore(root);
  await refresh(db, root);
  assert.deepEqual(paths(db), ['a.py']);
  db.close();
});

test('indexing leaves the repository untouched', async () => {
  const root = repo({ 'a.ts': 'export const a = 1;' });
  const snapshot = () => readdirSync(root, { recursive: true }).sort().map((p) => [p, statSync(join(root, p)).isFile() ? readFileSync(join(root, p), 'hex') : '']);
  const before = snapshot();
  const db = openStore(root);
  await refresh(db, root);
  db.close();
  assert.deepEqual(snapshot(), before);
});

test('a corrupt or outdated index is rebuilt', async () => {
  const root = repo({ 'a.ts': 'export const a = 1;' });
  writeFileSync(cachePath(root), 'not a database, just some text that is long enough to be read as a header '.repeat(20));
  let db = openStore(root);
  assert.equal((await refresh(db, root)).parsed.length, 1);
  db.exec("UPDATE meta SET value = 'old' WHERE key = 'version'");
  db.close();
  db = openStore(root);
  assert.equal((await refresh(db, root)).parsed.length, 1);
  db.close();
});

test('a cache that cannot be written falls back to the temporary folder, then to memory', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const root = repo({ 'a.ts': 'export const a = 1;' });
  const locked = tempDir();
  chmodSync(locked, 0o500);
  const count = (env) => spawnSync(process.execPath, [CLI, '-C', root, 'find', 'a'], { encoding: 'utf8', env: { ...process.env, ...env } });
  const temp = tempDir();
  const first = count({ WAKEMAP_CACHE: join(locked, 'x'), TMPDIR: temp });
  assert.deepEqual([first.status, first.stderr], [0, '']);
  assert.equal(readdirSync(temp).length, 1);
  const second = count({ WAKEMAP_CACHE: join(locked, 'x'), TMPDIR: locked });
  assert.deepEqual([second.status, second.stdout], [0, first.stdout]);
  chmodSync(locked, 0o700);
});

test('processes that start together agree', async () => {
  const files = {};
  for (let i = 0; i < 40; i++) files[`f${i}.ts`] = `export function f${i}() { return ${i}; }`;
  const root = repo(files);
  const src = new URL('../src/', import.meta.url);
  const code = `const { openStore } = await import('${src}store.js'); const { refresh } = await import('${src}refresh.js');
    const db = openStore(process.argv[1]); await refresh(db, process.argv[1]);
    console.log(db.prepare('SELECT count(*) n FROM symbols').get().n);`;
  const run = () => new Promise((done) => {
    const p = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', code, root]);
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (status) => done([status, out.trim()]));
  });
  assert.deepEqual(await Promise.all([run(), run(), run(), run()]), Array(4).fill([0, '40']));
});
