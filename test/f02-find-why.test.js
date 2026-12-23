import { repo, tempDir, write, commit, CLI } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { openStore } from '../src/store.js';
import { refresh } from '../src/refresh.js';
import { Graph } from '../src/resolve.js';
import { lookup, connect, label } from '../src/query.js';

const run = (root, ...args) => {
  const r = spawnSync(process.execPath, [CLI, '-C', root, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};

async function graphOf(files) {
  const root = tempDir();
  write(root, files);
  const db = openStore(root);
  await refresh(db, root);
  return new Graph(db);
}

/** Who calls or uses `name`, as `caller` or `caller?` when only likely. */
function users(graph, name) {
  const { symbol } = lookup(graph, name);
  return graph.incoming(symbol).links.map((l) => `${l.from ? label(l.from) : graph.files.get(l.ref.file_id).path}${l.likely ? '?' : ''}`).sort();
}

test('exact names rank above prefixes, and prefixes above word matches', () => {
  const root = repo({ 'a.ts': 'export const orderBook = 1;\nexport const order = 2;\nexport const cancelOrder = 3;' });
  const names = run(root, 'find', 'order').out.split('\n').map((l) => /const\s+(\w+) =/.exec(l)[1]);
  assert.deepEqual(names, ['order', 'orderBook', 'cancelOrder']);
  assert.equal(run(root, 'find', 'order', '--limit', '1').out.split('\n').length, 1);
});

test('a name is found by its separate words', () => {
  const root = repo({ 'a.ts': 'export class userService {}\nexport const other = 1;' });
  assert.match(run(root, 'find', 'user service').out, /^a\.ts:1-1 {2}class {2}class userService$/);
});

test('word endings do not hide a match', () => {
  const root = repo({ 'a.ts': 'export function verifySignature() {}\nexport function signature() {}' });
  assert.match(run(root, 'find', 'where are signatures verified').out, /^a\.ts:1-1/);
});

test('TypeScript links: imports, aliases, re-exports, typed values', async () => {
  const g = await graphOf({
    'src/store.ts': 'export class Store { save() {} }\nexport function open() {}\nexport default function main() {}',
    'src/index.ts': "export * from './store';\nexport { default as main } from './store';",
    'src/a.ts': "import { open as start, Store } from '.';\nexport function a() { start(); }\nexport function typed(s: Store) { s.save(); }",
    'src/b.ts': "import * as all from './store.js';\nimport { open } from '@/store';\nclass B { constructor(private store: all.Store) {} go() { this.store.save(); all.open(); } }",
    'src/c.ts': "import run from './store';\nrun();\nfunction open() {}\nopen();",
  });
  assert.deepEqual(users(g, 'src/store.ts:open'), ['B.go', 'a']);
  assert.deepEqual(users(g, 'Store.save'), ['B.go', 'typed']);
  assert.deepEqual(users(g, 'main'), ['src/c.ts']);
});

test('TypeScript links through export aliases', async () => {
  const g = await graphOf({
    'base.ts': 'class Hono { fetch() {} }\nexport { Hono as HonoBase };',
    'index.ts': "export { HonoBase as Base } from './base';",
    'a.ts': "import { HonoBase } from './base';\nexport class A extends HonoBase { go() { this.fetch(); } }",
    'b.ts': "import { Base } from './index';\nexport const b = () => new Base();",
  });
  assert.deepEqual(users(g, 'Hono'), ['A', 'b']);
  assert.deepEqual(users(g, 'Hono.fetch'), ['A.go']);
});

test('Go links: packages, receivers and fields', async () => {
  const g = await graphOf({
    'go.mod': 'module example.com/app\n',
    'store/store.go': 'package store\ntype Repo struct{}\nfunc (r *Repo) Load() {}\nfunc Open() *Repo { return nil }',
    'store/errors.go': 'package store\nfunc helper() { Open() }',
    'api/api.go': 'package api\nimport "example.com/app/store"\nimport "other.com/x/store2"\ntype H struct { repo *store.Repo }\nfunc (h *H) Get() { h.repo.Load(); store.Open(); store2.Open() }\nfunc Routes(h *H) { r.GET("/", h.Get) }',
  });
  assert.deepEqual(users(g, 'Open'), ['H.Get', 'helper']);
  assert.deepEqual(users(g, 'Repo.Load'), ['H.Get']);
  assert.deepEqual(users(g, 'H.Get'), ['Routes']);
});

test('Python links: relative imports, modules and inherited methods', async () => {
  const g = await graphOf({
    'app/__init__.py': '', 'app/db.py': 'class Base:\n    def save(self): pass\ndef query(): pass\n',
    'app/models.py': 'from .db import Base\nfrom . import db\nclass Order(Base):\n    def close(self):\n        self.save()\n        db.query()\n',
    'main.py': 'import app.db\nfrom app.models import Order\ndef go():\n    o = Order()\n    o.save()\n    app.db.query()\n',
  });
  assert.deepEqual(users(g, 'Base.save'), ['Order.close', 'go']);
  assert.deepEqual(users(g, 'query'), ['Order.close', 'go']);
});

test('Java links: packages, fields and calls through an interface', async () => {
  const dir = 'src/main/java/a/b';
  const g = await graphOf({
    [`${dir}/Repo.java`]: 'package a.b; public interface Repo { void save(); }',
    [`${dir}/SqlRepo.java`]: 'package a.b; public class SqlRepo implements Repo { public void save() {} }',
    [`${dir}/api/Api.java`]: 'package a.b.api; import a.b.Repo; class Api { private Repo repo; void post() { repo.save(); } }',
    'src/test/java/a/b/RepoTest.java': 'package a.b; class RepoTest { void t() { new SqlRepo().save(); SqlRepo r = new SqlRepo(); r.save(); } }',
  });
  assert.deepEqual(users(g, 'Repo.save'), ['Api.post']);
  assert.deepEqual(users(g, 'SqlRepo.save'), ['Api.post?', 'RepoTest.t']);
});

test('guesses are marked, and unclear or built-in names are not linked', async () => {
  const g = await graphOf({
    'a.ts': 'export class A { onlyHere() {} twice() {} map() {} }\nexport class B { twice() {} }',
    'b.ts': 'export function f(x) { x.onlyHere(); x.twice(); x.map(); }',
  });
  assert.deepEqual(users(g, 'A.onlyHere'), ['f?']);
  assert.deepEqual(users(g, 'A.twice'), []);
  assert.equal(g.incoming(lookup(g, 'A.twice').symbol).ambiguous, 1);
  assert.deepEqual(users(g, 'A.map'), []);
});

test('why finds the shortest of two routes, in either direction', async () => {
  const g = await graphOf({ 'a.ts': 'function a() { b(); d(); }\nfunction b() { c(); }\nfunction c() { d(); }\nfunction d() {}\nfunction alone() {}' });
  const at = (name) => lookup(g, name);
  const verbs = (x, y) => connect(g, at(x), at(y))?.map((s) => s.verb);
  assert.deepEqual(verbs('a', 'd'), ['calls']);
  assert.deepEqual(verbs('a', 'c'), ['calls', 'calls']);
  assert.deepEqual(verbs('c', 'a'), ['is called by', 'is called by']);
  assert.equal(connect(g, at('a'), at('alone')), null);
});

test('why prefers a real call chain to a shared test or type', async () => {
  const g = await graphOf({
    'a.ts': "import { b } from './b';\nexport function a(x: T) { b(); }\nexport interface T {}",
    'b.ts': "import { c } from './c';\nexport function b() { c(); }",
    'c.ts': "import { T } from './a';\nexport function c(x: T) {}",
    'a.test.ts': "import { a } from './a';\nimport { c } from './c';\ntest('x', () => { a(); c(); });",
  });
  assert.deepEqual(connect(g, lookup(g, 'a'), lookup(g, 'c')).map((s) => s.verb), ['calls', 'calls']);
});

test('exit codes and messages', () => {
  const root = repo({ 'a.ts': 'export class A { go() { help(); } }\nexport class B { go() {} }\nfunction help() {}\nfunction alone() {}' });
  const ambiguous = run(root, 'why', 'go', 'help');
  assert.equal(ambiguous.code, 2);
  assert.match(ambiguous.err, /\[A\] go\(\)[^]*\[B\] go\(\)/);
  assert.equal(run(root, 'why', 'A.go', 'help').code, 0);
  const typo = run(root, 'why', 'hepl', 'A');
  assert.equal(typo.code, 1);
  assert.match(typo.err, /Close names:\n.*help/);
  assert.deepEqual([run(root, 'why', 'help', 'alone').code, run(root, 'why', 'help', 'alone').out], [0, 'no link found']);
  assert.equal(run(root, 'find', 'zzzzzz').code, 1);
  assert.equal(run(root, 'why', 'help').code, 2);
  assert.equal(run(root, 'nonsense').code, 2);
  assert.equal(run(root, 'find', 'a', '--nope').code, 2);
  assert.match(run(root, '--version').out, /^\d+\.\d+\.\d+$/);
});

test('why mentions files that change together', () => {
  const root = repo({ 'a.ts': 'export const a = 0;', 'b.ts': 'export const b = 0;' });
  for (let i = 1; i < 4; i++) commit(root, { 'a.ts': `export const a = ${i};`, 'b.ts': `export const b = ${i};` });
  assert.match(run(root, 'why', 'a.ts', 'b.ts').out, /b\.ts changed in 4 of 4 commits that touched a\.ts/);
});
