import { repo, commit, write, CLI } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { cachePath } from '../src/store.js';
import { join } from 'node:path';

const run = (root, ...args) => {
  const r = spawnSync(process.execPath, [CLI, '-C', root, 'brief', ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.replace(/\n$/, ''), err: r.stderr.trim() };
};
const data = (root, ...args) => JSON.parse(run(root, ...args, '--json').out);

function shop() {
  const version = (i) => ({
    'src/service.ts': `import { save } from './store';\nexport function createOrder(id: string) {\n  return save(id, ${i});\n}\n`,
    'src/store.ts': `export function save(id: string, n: number) { return ${i}; }\n`,
    'db/orders.sql': `-- v${i}\nselect 1;\n`,
  });
  const root = repo({
    ...version(0),
    'src/api.ts': "import { createOrder } from './service';\nexport function post() { createOrder('1'); }\nexport function route() { post(); }\n",
    'src/bulk.ts': "import { createOrder } from './service';\nexport const all = () => ['1'].map(createOrder);\n",
    'src/service.test.ts': "import { createOrder } from './service';\ntest('x', () => { createOrder('1'); });\n",
  });
  for (let i = 1; i < 4; i++) commit(root, version(i));
  return root;
}
const root = shop();

test('the brief: target source, reasons, tests, history and footer', () => {
  const { out, code } = run(root, 'createOrder');
  assert.equal(code, 0);
  assert.equal(out, `target  src/service.ts:2-4  function createOrder(id: string)
export function createOrder(id: string) {
  return save(id, 3);
}

read next
src/store.ts:1-1  function save(id: string, n: number)  changed together in 4 of 4 commits; called by createOrder
src/api.ts:2-2  function post()  calls createOrder
src/bulk.ts:2-2  all = ()  uses createOrder
db/orders.sql:1-2  file  changed together in 4 of 4 commits
src/service.test.ts:1-2  file  tests createOrder in line 2
src/api.ts:3-3  function route()  calls post

other lines with createOrder
src/api.ts:1: import { createOrder } from './service';
src/api.ts:2: export function post() { createOrder('1'); }
src/bulk.ts:1: import { createOrder } from './service';
src/bulk.ts:2: export const all = () => ['1'].map(createOrder);
src/service.test.ts:1: import { createOrder } from './service';
src/service.test.ts:2: test('x', () => { createOrder('1'); });

code of the items above
src/store.ts:1-1
export function save(id: string, n: number) { return 3; }
src/api.ts:2-2
export function post() { createOrder('1'); }
src/bulk.ts:2-2
export const all = () => ['1'].map(createOrder);

~332 of 2500 tokens | history: ok`);
});

test('two signals outrank one', () => {
  const store = (d) => d.next.find((n) => n.name === 'save');
  assert.ok(store(data(root, 'createOrder')).score > store(data(root, 'createOrder', '--no-history')).score);
});

test('--no-history cites no history', () => {
  const { out } = run(root, 'createOrder', '--no-history');
  assert.doesNotMatch(out, /changed together/);
  assert.match(out, /history: unavailable \(turned off\)/);
});

test('files, paths relative to the current folder, and questions', () => {
  assert.equal(data(root, 'src/service.ts').targets[0].path, 'src/service.ts');
  const inside = spawnSync(process.execPath, [CLI, 'brief', 'service.ts', '--json'], { cwd: join(root, 'src'), encoding: 'utf8' });
  assert.equal(JSON.parse(inside.stdout).targets[0].path, 'src/service.ts');
  assert.equal(data(root, 'where are orders created?').targets[0].name, 'createOrder');
});

test('text mentions and dropped items keep their path', () => {
  const files = { 'a.ts': 'export function shipOrder() {}\n', 'docs/guide.md': 'Call `shipOrder` first.\n', 'notes.md': 'shipOrders is another word\n', 'yarn.lock': 'shipOrder\n' };
  for (let i = 10; i < 60; i++) files[`c${i}.ts`] = `import { shipOrder } from './a';\nexport function call${i}() { shipOrder(); }\n`;
  const many = repo(files);
  const small = data(many, 'shipOrder', '--budget', '600');
  const paths = [...small.next, ...small.also].map((n) => n.path);
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(small.also.length > 10);
  assert.deepEqual(data(many, 'shipOrder', '--budget', '5000').also, [{ path: 'docs/guide.md', why: 'text' }]);
  assert.match(run(many, 'shipOrder', '--budget', '5000').out, /^also mentioned in: docs\/guide\.md$/m);
});

test('tests are named, not just their file', () => {
  const go = repo({ 'a.go': 'package a\nfunc Add() {}\n', 'a_test.go': `package a\n${[1, 2, 3, 4, 5].map((i) => `func TestAdd${i}() { Add() }\n`).join('')}` });
  assert.match(run(go, 'Add').out, /^a_test\.go:1-6 {2}file {2}tests Add in TestAdd1:2, TestAdd2:3, TestAdd3:4, TestAdd4:5 and 1 more$/m);
});

test('unknown and ambiguous targets', () => {
  const none = run(root, 'zzzzzzzz');
  assert.deepEqual([none.code, none.out], [1, '']);
  assert.match(none.err, /plain text search/);
  const two = repo({ 'a.ts': 'export function x() {}', 'b.ts': 'export function x() {}' });
  assert.equal(run(two, 'x').code, 2);
  assert.equal(run(two, 'b.ts:x').code, 0);
  assert.equal(run(root, 'createOrder', '--budget', '100').code, 2);
});

test('the budget holds from 200 to 5000 tokens, and dropped items are the lowest ranked', () => {
  const files = { 'big.ts': `export class Big {\n${Array.from({ length: 80 }, (_, i) => `  method${i}(value: string) {\n    return value + ${i};\n  }`).join('\n')}\n}\n` };
  for (let i = 0; i < 80; i++) files[`callers/caller${i}.ts`] = `import { Big } from '../big';\nexport function caller${i}(b: Big) { b.method${i}('x'); }\n`;
  const big = repo(files);
  const full = data(big, 'Big', '--budget', '100000').next.map((n) => n.name);
  assert.equal(full.length, 80);
  for (const target of ['Big', 'big.ts', 'Big.method3', 'method caller value']) {
    for (const budget of [200, 201, 333, 700, 1200, 2500, 5000]) {
      const { out } = run(big, target, '--budget', String(budget));
      const claimed = Number(/~(\d+) of/.exec(out)[1]);
      assert.ok(out.length / 3.5 <= budget, `${target} at ${budget}: ${out.length / 3.5}`);
      assert.ok(Math.abs(claimed - out.length / 3.5) <= 2, `${target} at ${budget} claims ${claimed}`);
    }
  }
  const some = data(big, 'Big', '--budget', '1500');
  assert.deepEqual(some.next.map((n) => n.name), full.slice(0, some.next.length));
  assert.equal(some.next.length + some.leftOut, 80);
  assert.equal(some.targets[0].source, undefined);
  assert.equal(some.targets[0].outline.length + some.targets[0].membersLeftOut, 80);
});

test('every line range matches the file on disk', () => {
  for (const item of data(root, 'createOrder').next) {
    const rows = readFileSync(join(root, item.path), 'utf8').split('\n').slice(item.start - 1, item.end);
    if (item.name) assert.ok(rows[0].includes(item.name), item.path);
    assert.ok(item.reasons.length > 0);
  }
});

test('the same state gives the same output, whatever order it was indexed in', () => {
  const file = (i, v) => `import { hub } from './hub';\nexport function f${i}() { return hub(${v}); }\nexport function g${i}() { return f${i}(); }\n`;
  const names = [...'abcdefghijklmnop'];
  const live = repo({ 'hub.ts': 'export function hub(n: number) {}\n', ...Object.fromEntries(names.map((n) => [`${n}.ts`, file(n, 0)])) });
  run(live, 'hub');
  for (const n of ['m', 'c', 'a']) { // each edit moves that file to the end of the index
    write(live, { [`${n}.ts`]: file(n, 1) });
    run(live, 'hub');
  }
  const asked = [['hub'], ['hub.ts'], ['hub', '--budget', '300'], ['function hub return']];
  const incremental = asked.map((a) => run(live, ...a).out);
  rmSync(cachePath(live));
  assert.deepEqual(asked.map((a) => run(live, ...a).out), incremental);
});

test('an edit shows up in the very next brief', () => {
  const live = repo({ 'a.ts': 'export function a() { return 1; }\n' });
  run(live, 'a');
  commit(live, { 'a.ts': '\nexport function a() { return 2; }\n' });
  assert.match(run(live, 'a').out, /a\.ts:2-2[^]*return 2/);
});

test('a test that only names the target is listed with a reason, ahead of files that merely import it', () => {
  const files = {
    'src/ship.ts': 'export function shipOrder() {}\nexport function other() {}\n',
    'src/index.ts': "export * from './ship';\n",
    'test/cli.test.ts': "test('ships', () => { exec('shop shipOrder'); });\n",
    'test/unit.test.ts': "import { shipOrder } from '../src/ship';\ntest('x', () => { shipOrder(); });\n",
    'test/data/orders.md': 'shipOrder\n',
  };
  for (const n of ['a', 'b', 'c']) files[`test/more-${n}.test.ts`] = "exec('shipOrder');\nexec('shipOrder');\n";
  const r = repo(files);
  const { out } = run(r, 'shipOrder');
  assert.match(out, /^test\/unit\.test\.ts:1-2 {2}file {2}tests shipOrder in line 2$/m); // a real link needs no mention
  const mentioned = out.match(/^test\/\S+ {2}file {2}test that mentions shipOrder$/gm);
  assert.equal(mentioned.length, 3); // most matches first, and the rest stay below
  assert.match(out, /^also mentioned in: .*test\/cli\.test\.ts/m);
  assert.match(out, /^also mentioned in: .*test\/data\/orders\.md/m);
  assert.ok(out.indexOf('test that mentions') < out.indexOf('src/index.ts:1-1'));
  assert.doesNotMatch(run(r, 'test/unit.test.ts').out, /test that mentions/);
});

test('helpers from one file share a line, and stay separate in --json', () => {
  const names = Array.from({ length: 30 }, (_, i) => `helperNumber${i}`);
  const r = repo({
    'a.ts': `import { x, y } from './b';\n${names.map((n) => `const ${n} = () => 1;`).join('\n')}\nexport function main() {\n  x(); y();\n${names.map((n) => `  ${n}();`).join('\n')}\n}\n`,
    'b.ts': 'export function x() {}\nexport function y() {\n}\n',
  });
  const { out } = run(r, 'a.ts:main', '--budget', '5000');
  const lines = out.split('\n').filter((l) => l.startsWith('a.ts  called by main: '));
  assert.ok(lines.length > 1 && lines.every((l) => l.length < 280));
  assert.deepEqual(lines.flatMap((l) => l.split(': ')[1].split(', ')), names.map((n, i) => `${n}:${i + 2}`));
  assert.match(out, /^b\.ts:2-3 {2}function y\(\) {2}called by main$/m); // two are not worth grouping
  const json = data(r, 'a.ts:main', '--budget', '5000');
  assert.equal(json.next.length, 32);
  assert.ok(json.next.every((n) => n.name && n.start && n.reasons.length));
  const small = data(r, 'a.ts:main', '--budget', '600');
  assert.equal(small.next.length + small.leftOut, 32);
});

test('leftover budget goes to whole pieces of code, never at the cost of the list', () => {
  const files = { 'a.ts': `import { small, large } from './b';\nexport function start() {\n  small();\n  large();\n}\n`,
    'b.ts': `export function small() {\n  return 1;\n}\nexport function large() {\n${'  step();\n'.repeat(300)}}\n` };
  const app = repo(files);
  const tight = data(app, 'start', '--budget', '400');
  assert.deepEqual(tight.next.map((n) => n.name).sort(), ['large', 'small']);
  assert.deepEqual(tight.code.map((c) => c.name), ['small'], 'code that does not fit is left out, not cut');
  assert.equal(tight.code[0].source, files['b.ts'].split('\n').slice(0, 3).join('\n'));
  assert.deepEqual(data(app, 'start').code.map((c) => c.name).sort(), ['large', 'small']);
});

test('a setting that is not a symbol is still found by its lines', () => {
  const app = repo({ 'app.py': 'DEFAULTS = {\n    "COOKIE_SAMESITE": None,\n}\n\ndef get_samesite(config):\n    return config["COOKIE_SAMESITE"]\n',
    'docs/config.md': 'Use `COOKIE_SAMESITE` to set it.\n' });
  const { lines } = data(app, 'COOKIE_SAMESITE get_samesite');
  assert.deepEqual(lines.map((l) => `${l.path}:${l.line}`), ['app.py:2', 'docs/config.md:1'], 'and not the line already shown as source');
});
