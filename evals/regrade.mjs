// Usage: EVAL_HOME=... node evals/regrade.mjs <name> <task>. Grades finished sessions again after a task's test changed. Starts no sessions.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME, grade, tasks } from './lib.mjs';

const [name, id] = process.argv.slice(2);
const file = join(HOME, `${name}.jsonl`);
const task = tasks.find((t) => t.id === id);
const rows = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
for (const row of rows.filter((r) => r.task === id)) {
  const { passed } = grade(task, row.dir);
  console.log(`${id} ${row.arm} ${row.run}: ${row.passed ? 'pass' : 'fail'} → ${passed ? 'pass' : 'fail'}`);
  row.passedFirst ??= row.passed;
  row.passed = passed;
}
writeFileSync(file, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
