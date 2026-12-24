// Proves each task is fair: its hidden tests fail on the old code and pass with the real change.
import { applyReal, grade, tasks, workspace } from './lib.mjs';

const only = process.argv[2];
let bad = 0;
for (const task of tasks.filter((t) => t.kind === 'change' && (!only || t.id === only))) {
  const [before, after] = [false, true].map((all) => {
    const dir = workspace(task, all ? 'after' : 'before');
    applyReal(task, dir, { all });
    return grade(task, dir);
  });
  const ok = !before.passed && after.passed;
  console.log(`${ok ? 'ok ' : 'BAD'} ${task.id}: before ${before.passed ? 'passes' : 'fails'}, after ${after.passed ? 'passes' : 'fails'}`);
  if (!ok) { bad++; console.log((after.passed ? before : after).log.slice(-900)); }
}
process.exitCode = bad ? 1 : 0;
