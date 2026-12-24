// Usage: EVAL_HOME=... node evals/report.mjs [name]. Prints the comparison as Markdown.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME, tasks } from './lib.mjs';

const rows = readFileSync(join(HOME, `${process.argv[2] ?? 'main'}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const mean = (list, key) => list.reduce((sum, r) => sum + r[key], 0) / list.length;
const pick = (arm, test) => rows.filter((r) => r.arm === arm && test(r));
const k = (n) => `${Math.round(n / 1000)}k`;
const change = (a, b) => `${b >= a ? '+' : '−'}${Math.abs(Math.round((b / a - 1) * 100))}%`;

console.log('| Task | Passed without / with | Tokens without → with | Cost without → with | Seconds without → with | Skill used |\n| --- | --- | --- | --- | --- | --- |');
const line = (name, test) => {
  const [a, b] = [pick('without', test), pick('with', test)];
  if (!a.length || !b.length) return;
  const passed = (list) => `${list.filter((r) => r.passed).length} of ${list.length}`;
  console.log(`| ${name} | ${passed(a)} / ${passed(b)} | ${k(mean(a, 'tokens'))} → ${k(mean(b, 'tokens'))} (${change(mean(a, 'tokens'), mean(b, 'tokens'))}) | $${mean(a, 'cost').toFixed(2)} → $${mean(b, 'cost').toFixed(2)} (${change(mean(a, 'cost'), mean(b, 'cost'))}) | ${Math.round(mean(a, 'seconds'))} → ${Math.round(mean(b, 'seconds'))} | ${b.filter((r) => r.used).length} of ${b.length} |`);
};
for (const task of tasks) line(task.id, (r) => r.task === task.id);
line('**All code changes**', (r) => r.kind === 'change');
line('**Both quiet tasks**', (r) => r.kind === 'quiet');

// How sure can we be? Shuffle the arms within each task many times and see how often chance alone gives a gap this big.
const changes = tasks.filter((t) => t.kind === 'change').map((t) => ({ a: pick('without', (r) => r.task === t.id), b: pick('with', (r) => r.task === t.id) })).filter((t) => t.a.length && t.b.length);
let seed = 1;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const shuffled = (list) => list.map((v) => [random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
console.log();
for (const key of ['tokens', 'cost', 'seconds', 'turns']) {
  const gap = (sets) => sets.reduce((sum, { a, b }) => sum + Math.log(mean(b, key) / mean(a, key)), 0) / sets.length;
  const real = gap(changes);
  let hits = 0;
  for (let i = 0; i < 5000; i++) {
    const mixed = changes.map(({ a, b }) => { const all = shuffled([...a, ...b]); return { a: all.slice(0, a.length), b: all.slice(a.length) }; });
    if (Math.abs(gap(mixed)) >= Math.abs(real) - 1e-9) hits++;
  }
  console.log(`- ${key}: ${Math.round((Math.exp(real) - 1) * 100)}% on the average code change; chance alone gives a gap this big in ${Math.round(hits / 50)}% of shuffles`);
}
const odd = rows.filter((r) => r.ended !== 'success' || r.skillListed !== (r.arm === 'with'));
console.log(`- ${rows.length} sessions; ${odd.length} ended early or had the wrong setup${odd.map((r) => ` (${r.task} ${r.arm} ${r.run}: ${r.ended})`).join('')}`);
