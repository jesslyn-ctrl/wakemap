// Prepares EVAL_HOME: the projects as they were before each change, their dependencies, and the skill.
// It downloads nine public projects and their packages. Existing folders are kept. Name a set (small or large) to prepare only that one.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, HOME, env, git, tasks } from './lib.mjs';

const URLS = {
  chi: 'https://github.com/go-chi/chi', gin: 'https://github.com/gin-gonic/gin', hono: 'https://github.com/honojs/hono',
  flask: 'https://github.com/pallets/flask', httpx: 'https://github.com/encode/httpx',
  django: 'https://github.com/django/django', hugo: 'https://github.com/gohugoio/hugo', core: 'https://github.com/vuejs/core',
  caddy: 'https://github.com/caddyserver/caddy',
};
const PYTHON = ['pytest<8.2', 'werkzeug>=3.1,<3.2', 'jinja2', 'itsdangerous', 'click', 'blinker', 'certifi', 'idna', 'anyio', 'sniffio',
  'httpcore>=1,<1.0.6', 'h11', 'h2', 'brotli', 'rich', 'pygments', 'trio', 'trustme', 'uvicorn', 'chardet==5.2.0', 'cryptography', 'socksio', 'asgiref>=3.9.1', 'sqlparse>=0.5.0'];
const PNPM = { hono: '12.6.0', core: '' }; // '' means the version the project asks for
const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, stdio: 'inherit', env: { ...env, GOCACHE: join(HOME, 'gocache') } });

for (const dir of ['clones', 'base', 'gocache', 'skillhome/.claude']) mkdirSync(join(HOME, dir), { recursive: true });

for (const task of tasks.filter((t) => t.kind === 'change' && (!process.argv[2] || t.set === process.argv[2]))) {
  const clone = join(HOME, 'clones', task.repo);
  if (!existsSync(clone)) run(HOME, 'git', 'clone', '--quiet', URLS[task.repo], clone);
  const base = join(HOME, 'base', task.id);
  if (existsSync(base)) continue;
  // Fetch only the parent commit and what came before it, so the answer is not in the copy's history.
  const parent = git(clone, 'rev-parse', `${task.commit}^`).trim();
  const temp = `${base}.partial-${process.pid}`;
  run(HOME, 'git', 'init', '--quiet', temp);
  git(clone, 'branch', '--force', `eval-${task.id}`, parent);
  git(temp, 'fetch', '--quiet', '--no-tags', clone, `eval-${task.id}`);
  git(temp, 'checkout', '--quiet', '-B', 'main', parent);
  if (task.repo in PNPM) {
    const version = PNPM[task.repo] || JSON.parse(readFileSync(join(temp, 'package.json'), 'utf8')).packageManager.match(/@([\d.]+)/)[1];
    run(temp, 'npx', '--yes', `pnpm@${version}`, 'install', '--frozen-lockfile', '--ignore-scripts');
  }
  if (existsSync(join(temp, 'go.mod'))) run(temp, 'go', 'mod', 'download');
  renameSync(temp, base);
}

if (!existsSync(join(HOME, 'venv'))) {
  run(HOME, 'python3', '-m', 'venv', join(HOME, 'venv'));
  run(HOME, join(HOME, 'venv', 'bin', 'pip'), 'install', '--quiet', ...PYTHON);
}
execFileSync(process.execPath, [join(HERE, '..', 'bin', 'wakemap'), 'install', '--yes'], { stdio: 'inherit', env: { ...process.env, HOME: join(HOME, 'skillhome') } });
