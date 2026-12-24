// Finds files that mention a name in plain text, such as docs, changelogs and config.
import { spawnSync } from 'node:child_process';
import { GIT } from './scan.js';
import { isCounted } from './history.js';

const MAX_NAMES = 40;

/** Text to look for, as groups of names. A method such as `JSON` counts only where its type appears too. */
export function searchNames(graph, targets) {
  const names = [];
  const groups = [];
  for (const { symbol, file } of targets) {
    if (symbol?.parent) groups.push({ names: [symbol.name, symbol.parent], all: true });
    else if (symbol) names.push(symbol.name);
    else names.push(...topNames(graph, file));
  }
  const unique = [...new Set(names)].filter((n) => n.length > 2 && n !== 'default').slice(0, MAX_NAMES);
  return unique.length ? [{ names: unique, all: false }, ...groups] : groups;
}

function topNames(graph, file) {
  const top = graph.symbolsIn(file.id).filter((s) => !s.parent);
  const exported = top.filter((s) => s.exported);
  return (exported.length ? exported : top).map((s) => s.name);
}

/** Files in a git repository that contain these names as whole words, most matches first. */
export function mentions(root, groups) {
  const found = new Map();
  for (const m of groups.flatMap((g) => grep(root, g))) found.set(m.path, { path: m.path, count: m.count + (found.get(m.path)?.count ?? 0) });
  return [...found.values()].filter((m) => isCounted(m.path)).sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : 1));
}

function grep(root, { names, all }) {
  if (!GIT) return [];
  const args = ['-C', root, 'grep', '--untracked', '-c', '-z', '-I', '-w', '-F', ...(all ? ['--all-match'] : []), ...names.flatMap((n) => ['-e', n])];
  const r = spawnSync(GIT, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) return []; // no match, or not a git repository
  return r.stdout.split('\n').filter(Boolean).map((row) => row.split('\0'))
    .map(([path, count]) => ({ path, count: Number(count) }));
}
