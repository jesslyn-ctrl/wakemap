// Picks past commits as test cases, and measures each method on one of them.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isCounted } from '../src/history.js';
import { isTest, langOf } from '../src/scan.js';
import { openStore } from '../src/store.js';
import { refresh } from '../src/refresh.js';
import { Graph } from '../src/resolve.js';
import { loadHistory } from '../src/history.js';
import { openSession } from '../src/session.js';
import { brief, estimate } from '../src/brief.js';

export const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'ignore'] });

const order = (seed, text) => createHash('sha1').update(`${seed} ${text}`).digest('hex');

/**
 * Commits that changed 2 to 10 counted files that already existed, in a repeatable random order.
 * `split` keeps the commits used for tuning apart from those used for reporting.
 */
export function pickCases(dir, head, { seed, split, count }) {
  const log = git(dir, 'log', '--no-merges', '-n', '1200', '--no-renames', '--name-status', '-z', '--format=tformat:%x01%H %P', head);
  const cases = [];
  for (const entry of log.split('\x01').slice(1)) {
    const [first, ...rest] = entry.split('\0');
    const [commit, parent] = first.trim().split(' ');
    if (!parent || (order('split', commit) < '8') !== (split === 'tune')) continue;
    const files = [];
    for (let i = 0; i + 1 < rest.length; i += 2) if (rest[i].trim() === 'M' && isCounted(rest[i + 1])) files.push(rest[i + 1]);
    if (files.length < 2 || files.length > 10) continue;
    const sources = files.filter((f) => langOf(f) && !isTest(f)).sort((a, b) => (order(seed + commit, a) < order(seed + commit, b) ? -1 : 1));
    if (sources.length) cases.push({ age: cases.length, commit, parent, target: sources[0], answers: files.filter((f) => f !== sources[0]) });
  }
  return cases.sort((a, b) => (order(seed, a.commit) < order(seed, b.commit) ? -1 : 1)).slice(0, count)
    .sort((a, b) => a.age - b.age); // neighbours share most files, so less is indexed again
}

/** Put the working copy at the parent commit, so the answer lies in the future. */
export function rewind(dir, { parent }) {
  git(dir, 'checkout', '-q', '-f', '--detach', parent);
}

const score = (found, answers) => answers.filter((a) => found.has(a)).length / answers.length;

function search(dir, names, target) {
  if (!names.length) return [];
  const r = spawnSync('git', ['-C', dir, 'grep', '-c', '-z', '-I', '-w', '-F', ...names.flatMap((n) => ['-e', n])], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error || r.status > 1) throw r.error ?? new Error(r.stderr); // status 1 means no match
  return r.stdout.split('\n').filter(Boolean).map((row) => row.split('\0')).map(([p, n]) => [p, Number(n)])
    .filter(([p]) => p !== target).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/** The smallest named piece of the target file that the commit changed, or null when it changed none. */
function changedSymbol(dir, c, symbols) {
  const hunks = [...git(dir, 'diff', '-U0', '--no-ext-diff', c.parent, c.commit, '--', c.target).matchAll(/^@@ -(\d+)(?:,(\d+))?/gm)];
  for (const [, start, count = '1'] of hunks) {
    const around = symbols.filter((s) => s.name.length > 2 && s.start_line <= Number(start) && s.end_line >= Number(start) + Math.max(0, count - 1));
    if (around.length) return around.sort((a, b) => a.end_line - a.start_line - (b.end_line - b.start_line) || a.id - b.id)[0];
  }
  return null;
}

/** @returns {Promise<object[]>} one row per method and budget: `{method, budget, recall, tokens}`, plus `main` and `tests` for
 * the share of all files, and of test files, that made the main list with a reason */
export async function measure(dir, c, budgets, by = 'file', keep = () => {}) {
  const db = openStore(dir);
  try {
    await refresh(db, dir);
    const graph = new Graph(db);
    const history = await loadHistory(db, dir);
    const file = graph.paths.get(c.target);
    if (!file) return [];
    const symbol = by === 'symbol' ? changedSymbol(dir, c, graph.symbolsIn(file.id)) : null;
    if (by === 'symbol' && !symbol) return [];
    const rows = [];
    const tests = c.answers.filter(isTest);
    const off = { status: 'unavailable', reason: 'turned off' };
    for (const budget of budgets) {
      for (const [method, h] of [['wakemap', history], ['wakemap, no history', off]]) {
        const { text, data } = brief(graph, dir, [symbol ? { symbol } : { file }], { budget, history: h, session: openSession(db, null), code: false });
        keep(text);
        const main = new Set(data.next.map((n) => n.path));
        rows.push({ method, budget, recall: score(new Set([...main, ...data.also.map((n) => n.path)]), c.answers), tokens: estimate(text),
          main: score(main, c.answers), tests: tests.length ? score(main, tests) : null });
      }
    }
    const symbols = graph.symbolsIn(file.id).filter((s) => !s.parent && s.name.length > 2);
    const exported = symbols.filter((s) => s.exported);
    const names = symbol ? [symbol.name] : [...new Set((exported.length ? exported : symbols).map((s) => s.name))].filter((n) => n !== 'default');
    const hits = search(dir, names, c.target);
    for (const budget of [...budgets, Infinity]) {
      const listed = new Set();
      let listCost = 0;
      for (const [path, n] of hits) {
        const cost = estimate(`${path}:${n}\n`);
        if (listCost + cost > budget) break;
        listCost += cost;
        listed.add(path);
      }
      rows.push({ method: 'search, names only', budget, recall: score(listed, c.answers), tokens: listCost });
      const opened = new Set();
      let readCost = listCost;
      for (const path of listed) {
        const cost = estimate(readFileSync(join(dir, path), 'utf8'));
        if (readCost + cost > budget) break;
        readCost += cost;
        opened.add(path);
      }
      rows.push({ method: 'search and read', budget, recall: score(opened, c.answers), tokens: readCost });
    }
    return rows;
  } finally {
    db.close();
  }
}
