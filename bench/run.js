// Usage: node bench/run.js [--split tune|report] [--by file|symbol] [--count 40] [--write]
// Clones the repositories into .bench/ and prints recall and token cost per method.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { git, measure, pickCases, rewind } from './cases.js';

const { values: o } = parseArgs({ options: {
  split: { type: 'string', default: 'report' }, count: { type: 'string', default: '40' }, seed: { type: 'string', default: 'wakemap' },
  by: { type: 'string', default: 'file' }, repo: { type: 'string' }, write: { type: 'boolean' },
} });
const BUDGETS = [600, 1200, 2500];
const home = fileURLToPath(new URL('../.bench/', import.meta.url));
const repos = JSON.parse(readFileSync(new URL('./repos.json', import.meta.url), 'utf8'));
process.env.WAKEMAP_CACHE = join(home, 'cache');

if (o.repo) { // one repository, in its own process
  const { url, commit } = repos.find((r) => r.name === o.repo);
  const dir = join(home, o.repo);
  if (!existsSync(dir)) git('.', 'clone', '-q', '--single-branch', url, dir);
  const rows = [];
  const sample = [];
  for (const [i, c] of pickCases(dir, commit, { seed: o.seed, split: o.split, count: Number(o.count) }).entries()) {
    rewind(dir, c);
    const got = await measure(dir, c, BUDGETS, o.by, (text) => { if (sample.length < 40) sample.push(text); });
    rows.push(...got.map((r) => ({ ...r, repo: o.repo, case: i, budget: r.budget === Infinity ? 'none' : r.budget })));
  }
  rewind(dir, { parent: commit });
  writeFileSync(join(home, `${o.repo}.json`), JSON.stringify({ rows, sample }));
} else {
  mkdirSync(home, { recursive: true });
  const queue = [...repos];
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      await promisify(execFile)(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url), '--repo', r.name, '--split', o.split, '--count', o.count, '--seed', o.seed, '--by', o.by]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, availableParallelism() >> 1)) }, worker));
  const results = repos.map((r) => ({ ...r, ...JSON.parse(readFileSync(join(home, `${r.name}.json`), 'utf8')) }));
  report(results);
}

function report(results) {
  const rows = results.flatMap((r) => r.rows);
  const mean = (all, key) => {
    const list = all.filter((r) => typeof r[key] === 'number');
    return list.length ? list.reduce((n, r) => n + r[key], 0) / list.length : NaN;
  };
  const pct = (x) => (Number.isNaN(x) ? '' : `${(100 * x).toFixed(1)}%`);
  const out = [];
  const pick = (method, budget, repo) => rows.filter((r) => r.method === method && r.budget === budget && (!repo || r.repo === repo));
  const cases = pick('wakemap', 1200).length;
  out.push(`Split: ${o.split}, by: ${o.by}, seed: ${o.seed}, ${cases} commits`, '');
  out.push('| Method | Budget | Files found | In main list | Tests in main list | Tokens used |', '|---|---:|---:|---:|---:|---:|');
  for (const budget of [...BUDGETS, 'none']) {
    for (const method of ['wakemap', 'wakemap, no history', 'search, names only', 'search and read']) {
      const list = pick(method, budget);
      if (list.length) out.push(`| ${method} | ${budget} | ${pct(mean(list, 'recall'))} | ${pct(mean(list, 'main'))} | ${pct(mean(list, 'tests'))} | ${Math.round(mean(list, 'tokens'))} |`);
    }
  }
  out.push('', 'Files found per repository, at 1,200 tokens:', '');
  out.push('| Repository | Language | Commits | wakemap | no history | names only | search and read |', '|---|---|---:|---:|---:|---:|---:|');
  for (const r of results) {
    const cell = (m) => pct(mean(pick(m, 1200, r.name), 'recall'));
    out.push(`| ${r.name} | ${r.language} | ${pick('wakemap', 1200, r.name).length} | ${cell('wakemap')} | ${cell('wakemap, no history')} | ${cell('search, names only')} | ${cell('search and read')} |`);
  }
  console.log(out.join('\n'));
  if (o.write) writeFileSync(join(home, 'results.md'), `${out.join('\n')}\n`);
}
