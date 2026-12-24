import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dirs = [];
process.on('exit', () => dirs.forEach((d) => {
  try { rmSync(d, { recursive: true, force: true }); } catch (error) {
    // Windows will not delete an index that a test still has open. It is in the temporary folder either way.
    if (process.platform !== 'win32') throw error;
  }
}));

export function tempDir() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'wakemap-test-')));
  dirs.push(dir);
  return dir;
}

// Every test process gets its own cache, never the user's.
process.env.WAKEMAP_CACHE = tempDir();

export const CLI = fileURLToPath(new URL('../bin/wakemap', import.meta.url));

export function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

export function git(root, ...args) {
  const config = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
    '-c', 'maintenance.auto=false', '-c', 'gc.auto=0']; // no background cleanup changing files during a test
  return execFileSync('git', ['-C', root, ...config, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export function commit(root, files, message = 'change') {
  write(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', message);
}

export function repo(files = {}) {
  const root = tempDir();
  git(root, 'init', '-q');
  if (Object.keys(files).length) commit(root, files, 'initial');
  return root;
}

/** A name with everything awkward that this system allows; Windows forbids quotes. */
export const ODD_NAME = process.platform === 'win32' ? "ordre été 'x'.ts" : 'ordre été "x".ts';
