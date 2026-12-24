// Combines code links, tests and history into one ordered reading list.
import { label } from './query.js';
import { changesWith } from './history.js';
import { isTest, langOf } from './scan.js';

export const WEIGHTS = {
  call: 0.8, use: 0.8, inherit: 0.8, test: 0.7, history: 0.7, callee: 0.6, type: 0.5, usedType: 0.5, importer: 0.4, second: 0.3,
  mention: 0.55, // below a callee: text is weaker evidence than a code link
};
const MAX_MENTIONS = 3;
const VERB = { call: 'calls', use: 'uses', inherit: 'extends', type: 'uses type' };

/**
 * @param {object[]} targets lookups: `{file}` or `{symbol}`
 * @param {{path: string}[]} options.inText files that name a target in plain text, best first
 * @returns {{items: object[], ambiguous: number}} each item: `{path, symbol, score, reasons}`
 */
export function rank(graph, targets, { history = true, inText = [] } = {}) {
  const items = new Map();
  const inside = new Set();
  const targetFiles = new Map(); // file -> the imported names that matter, or null for all
  let ambiguous = 0;

  const spots = new Map(); // test file -> the tests inside it that touch the target
  const signal = (file, symbol, type, weight, reason) => {
    const key = symbol ? `s${symbol.id}` : `f${file.path}`;
    if (!items.has(key)) items.set(key, { path: file.path, symbol, signals: new Map() });
    const { signals } = items.get(key);
    if (!(signals.get(type)?.weight >= weight)) signals.set(type, { weight, reason });
  };
  const scoreOf = (item) => 1 - [...item.signals.values()].reduce((p, s) => p * (1 - s.weight), 1);
  const bestIn = (path) => [...items.values()].filter((i) => i.path === path && i.symbol).sort((a, b) => scoreOf(b) - scoreOf(a))[0];

  const groups = targets.map((t) => {
    const file = t.file ?? graph.files.get(t.symbol.file_id);
    const symbols = t.file ? graph.symbolsIn(file.id) : [t.symbol, ...graph.members(t.symbol)];
    symbols.forEach((s) => inside.add(s.id));
    const names = t.file ? null : [t.symbol.name, t.symbol.parent, ...(t.symbol.is_default ? ['default'] : [])];
    targetFiles.set(file, names && targetFiles.get(file) !== null ? [...(targetFiles.get(file) ?? []), ...names] : null);
    return { file, symbols, name: t.file ? null : label(t.symbol), whole: Boolean(t.file) };
  });

  const callers = [];
  for (const { file, symbols, name, whole } of groups) {
    for (const s of symbols) {
      const found = graph.incoming(s);
      ambiguous += found.ambiguous;
      for (const { ref, from, likely } of found.links) {
        if (from && inside.has(from.id)) continue;
        const source = graph.files.get(ref.file_id);
        if (whole && source.id === file.id) continue;
        const sure = likely ? 'likely ' : '';
        const half = likely ? 0.5 : 1;
        if (source.is_test && !file.is_test) {
          if (!spots.has(source.path)) spots.set(source.path, new Map());
          const spot = from ? `${label(from)}:${from.start_line}` : `line ${ref.line}`;
          if (!likely || !spots.get(source.path).has(spot)) spots.get(source.path).set(spot, likely);
          signal(source, null, 'test', WEIGHTS.test * half, `${sure}tests ${name ?? label(s)}`);
        } else {
          signal(source, from, 'in', WEIGHTS[ref.kind] * half, `${sure}${VERB[ref.kind]} ${label(s)}`);
          if (['function', 'method'].includes(from?.kind) && !likely && (ref.kind === 'call' || ref.kind === 'use')) callers.push(from);
        }
      }
      for (const { ref, to, likely } of graph.outgoing({ symbol: s })) {
        if (inside.has(to.id)) continue;
        const type = ref.kind === 'type';
        const verb = type ? 'type used by' : ref.kind === 'inherit' ? 'extended by' : 'called by';
        signal(graph.files.get(to.file_id), to, 'out', (type ? WEIGHTS.usedType : WEIGHTS.callee) * (likely ? 0.5 : 1), `${likely ? 'likely ' : ''}${verb} ${label(s)}`);
      }
    }
  }
  for (const caller of [...new Map(callers.map((s) => [s.id, s])).values()].slice(0, 10)) {
    for (const { ref, from, likely } of graph.incoming(caller).links) {
      const file = graph.files.get(ref.file_id);
      if (!from || likely || ref.kind === 'type' || file.is_test || inside.has(from.id) || from.id === caller.id) continue;
      signal(file, from, 'second', WEIGHTS.second, `${VERB[ref.kind]} ${label(caller)}`);
    }
  }
  for (const [file, names] of targetFiles) {
    for (const { file: from } of graph.importers(file.id, names)) {
      if (targetFiles.has(from) || bestIn(from.path)) continue;
      const test = from.is_test && !file.is_test;
      if (test && items.has(`f${from.path}`)) continue; // already listed as a test
      signal(from, null, 'import', WEIGHTS.importer, `imports ${file.path}`);
    }
    if (!history) continue;
    for (const { path, together, total, confidence } of changesWith(graph.db, file.path)) {
      if ([...targetFiles.keys()].some((f) => f.path === path)) continue;
      const known = bestIn(path);
      signal({ path }, known?.symbol ?? null, 'history', WEIGHTS.history * confidence, `changed together in ${together} of ${total} commits`);
    }
  }

  // Tests that reach the target without importing it, such as by running a command, still name it.
  if (![...targetFiles.keys()].some((f) => f.is_test)) {
    const tests = inText.filter(({ path }) => isTest(path) && langOf(path) && !spots.has(path)).slice(0, MAX_MENTIONS);
    const names = groups.map((g) => g.name ?? g.file.path.split('/').pop());
    for (const { path } of tests) signal({ path }, null, 'mention', WEIGHTS.mention, `test that mentions ${groups.some((g) => g.whole) ? 'names from ' : ''}${names.join(' or ')}`);
  }

  const at = (path) => {
    const all = [...spots.get(path)].sort((a, b) => a[1] - b[1]).map(([spot]) => spot); // certain ones first
    return ` in ${all.slice(0, 4).join(', ')}${all.length > 4 ? ` and ${all.length - 4} more` : ''}`;
  };
  const list = [...items.values()].map((item) => ({
    path: item.path, symbol: item.symbol, score: scoreOf(item),
    reasons: [...item.signals].sort(([, a], [, b]) => b.weight - a.weight).map(([type, s]) => (type === 'test' ? s.reason + at(item.path) : s.reason)),
    helper: item.signals.size === 1 && item.signals.has('out'),
  }));
  list.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
    || (a.symbol?.start_line ?? 0) - (b.symbol?.start_line ?? 0) || (label(a.symbol ?? { name: '' }) < label(b.symbol ?? { name: '' }) ? -1 : 1));
  return { items: list, ambiguous };
}
