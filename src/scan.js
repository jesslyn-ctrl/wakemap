// Lists the source files of a repository. Never writes to it.
import { execFileSync } from 'node:child_process';
import { readdirSync, lstatSync, realpathSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve, delimiter, isAbsolute } from 'node:path';

const LANGS = {
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  go: 'go', py: 'python', java: 'java',
};
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', 'target']);
export const MAX_BYTES = 512 * 1024;

export const langOf = (path) => LANGS[/\.([a-z]+)$/.exec(path)?.[1]] ?? null;

export function isTest(path) {
  return /\.(test|spec)\.[a-z]+$|(^|\/)(__tests__|tests?)\/|_test\.(go|py)$|(^|\/)test_[^/]*\.py$|Tests?\.java$/.test(path);
}

/** The full path of a program on the PATH, or null. Entries relative to the current folder do not count. */
export function onPath(name, path = process.env.PATH ?? '') {
  const dirs = path.split(delimiter).map((d) => d.replace(/^"(.*)"$/, '$1')).filter(isAbsolute);
  return dirs.map((d) => join(d, name)).find((file) => existsSync(file)) ?? null;
}

/** Windows looks for programs in the current folder first, so a repository could supply its own git.exe. */
export const GIT = process.platform === 'win32' ? onPath('git.exe') : 'git';

/** The one true spelling of a path: links followed, and Windows short names written out. */
export const realPath = (path) => realpathSync.native(path);

/** Source text with Windows line endings made plain. */
export const readText = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

/** Run git in `root`; returns stdout, or null when git fails. */
export function git(root, args) {
  try {
    return execFileSync(GIT, ['-C', root, ...args], {
      encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

/** The repository root containing `dir`, or `dir` itself outside git. */
export function findRoot(dir) {
  const top = git(dir, ['rev-parse', '--show-toplevel']);
  return realPath(top ? top.replace(/\n$/, '') : resolve(dir));
}

function walk(root, rel = '', out = []) {
  for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const path = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(root, path, out);
    } else if (e.isFile()) out.push(path);
  }
  return out;
}

/**
 * @returns {{files: {path: string, lang: string, size: number, mtime: string}[], goModules: {dir: string, module: string}[]}}
 */
export function scan(root) {
  const listed = git(root, ['ls-files', '-z', '-co', '--exclude-standard']);
  const paths = listed === null ? walk(root) : [...new Set(listed.split('\0'))].filter(Boolean);
  const files = [];
  const goModules = [];
  for (const path of paths) {
    if (/(^|\/)go\.mod$/.test(path)) {
      try {
        const module = /^module\s+"?([^\s"]+)/m.exec(readText(join(root, path)))?.[1];
        if (module) goModules.push({ dir: path === 'go.mod' ? '' : dirname(path), module });
      } catch { /* listed but deleted from disk */ }
    }
    const lang = langOf(path);
    if (!lang) continue;
    let st;
    try { st = lstatSync(join(root, path), { bigint: true }); } catch { continue; }
    if (!st.isFile()) continue;
    files.push({ path, lang, size: Number(st.size), mtime: String(st.mtimeNs) });
  }
  return { files, goModules };
}
