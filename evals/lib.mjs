// Shared by the evaluation scripts. EVAL_HOME holds the prepared projects and all results.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = fileURLToPath(new URL('.', import.meta.url));
export const HOME = process.env.EVAL_HOME;
if (!HOME) throw new Error('Set EVAL_HOME to a folder for projects and results. See evals/README.md.');
export const tasks = JSON.parse(readFileSync(join(HERE, 'tasks.json'), 'utf8'));
export const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
export const env = { ...process.env, PATH: [join(HOME, 'venv', 'bin'), process.env.PATH].join(delimiter) };

/** A new copy of the project as it was just before the change. */
export function workspace(task, label) {
  mkdirSync(join(HOME, 'work'), { recursive: true });
  const dir = join(mkdtempSync(join(HOME, 'work', `${task.id}-${label}-`)), task.repo);
  execFileSync('cp', process.platform === 'darwin' ? ['-Rc', join(HOME, 'base', task.from ?? task.id), dir] : ['-R', join(HOME, 'base', task.from ?? task.id), dir]);
  return dir;
}

const isTest = (path) => /test/i.test(path);

/** Put files from the real commit into `dir`: its tests, or all of it. */
export function applyReal(task, dir, { all = false } = {}) {
  const clone = join(HOME, 'clones', task.repo);
  for (const path of git(clone, 'show', '--name-only', '--format=', task.commit).split('\n').filter((p) => p && (all || isTest(p)))) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), git(clone, 'show', `${task.commit}:${path}`));
  }
  const extra = join(HERE, 'extra', task.id);
  if (existsSync(extra)) cpSync(extra, dir, { recursive: true });
}

/** Run the hidden tests in `dir`. */
export function grade(task, dir) {
  const python = { flask: 'src', httpx: '.', django: '.' }[task.repo];
  const r = spawnSync(task.test, { cwd: dir, shell: true, encoding: 'utf8', timeout: 240_000, env: { ...env, ...(python && { PYTHONPATH: join(dir, python) }) } });
  return { passed: r.status === 0, log: `${r.stdout}${r.stderr}` };
}
