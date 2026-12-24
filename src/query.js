// Finds what the user named, and explains how two things connect.
import { words } from './store.js';

const STOP = new Set('a an and are as at be by can change do does for from get how i in into is it its of on or that the their this to we what when where which who why with add make fix update'.split(' '));

export const label = (s) => (s.parent ? `${s.parent}.${s.name}` : s.name);

/** Search by exact name, then prefix, then words. */
export function find(graph, text, limit = 10) {
  const { db } = graph;
  const found = new Map();
  const add = (rows) => rows.forEach((s) => { if (!found.has(s.id)) found.set(s.id, s); });
  const [, parent, name] = /^(?:(\w+)(?:\.|#|::))?(\S+)$/.exec(text.trim()) ?? [];
  if (name) {
    const order = 'ORDER BY s.name != ?, f.is_test, s.exported DESC, length(s.name), f.path, s.start_line LIMIT ?';
    const from = 'SELECT s.* FROM symbols s JOIN files f ON f.id = s.file_id WHERE';
    const mine = (rows) => rows.filter((s) => !parent || s.parent === parent);
    add(mine(db.prepare(`${from} s.name = ? COLLATE NOCASE ${order}`).all(name, name, 500)));
    if (found.size < limit && !parent) {
      const like = `${name.replace(/[\\%_]/g, '\\$&')}%`;
      add(db.prepare(`${from} s.name LIKE ? ESCAPE '\\' ${order}`).all(like, name, limit));
    }
  }
  if (found.size < limit) add(search(graph, text, limit));
  return [...found.values()].slice(0, limit);
}

/** Word search, ranked by how many of the words appear in the name itself. */
export function search(graph, text, limit, minShare = 0) {
  const all = [...new Set(words(text))];
  const useful = all.filter((w) => !STOP.has(w) && w.length > 1);
  const terms = useful.length ? useful : all;
  if (!terms.length) return [];
  const stem = (w) => (w.length > 4 ? w.replace(/(ying|ied|ies|ing|ed|es|s|y)$/, '') : w);
  // Rare words say more than common ones, so shortlist by how unusual the matching words are.
  const total = graph.db.prepare('SELECT count(*) n FROM symbols').get().n;
  const starts = graph.db.prepare('SELECT DISTINCT symbol_id id FROM symbol_words WHERE word >= ? AND word < ?');
  const weight = new Map();
  for (const term of terms) {
    const hits = starts.all(stem(term), `${stem(term)}\u{10ffff}`);
    for (const { id } of hits) weight.set(id, (weight.get(id) ?? 0) + Math.log(1 + total / hits.length));
  }
  const count = (t) => { const have = words(t ?? ''); return terms.filter((w) => have.some((h) => h.startsWith(stem(w)))).length; };
  const shortlist = [...weight].sort((a, b) => b[1] - a[1]).filter(([, w], i, all) => i < 200 || w === all[199][1]).slice(0, 2000);
  const scored = shortlist.map(([id, rarity]) => {
    const s = graph.symbol(id);
    const file = graph.files.get(s.file_id);
    const inName = count(s.name);
    const score = 3 * inName + 2 * inName / words(s.name).length + 1.5 * count(s.parent) + count(file.path) + 0.5 * count(s.signature);
    return { s, rarity, path: file.path, score: score * (file.is_test ? 0.5 : 1) };
  });
  scored.sort((a, b) => b.score - a.score || b.rarity - a.rarity || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.s.start_line - b.s.start_line));
  return scored.filter((x) => x.score >= scored[0].score * minShare).slice(0, limit).map((x) => x.s);
}

/** Edit distance, counting two swapped letters as one mistake. */
function distance(a, b) {
  const rows = [Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

/** Up to three names within a couple of typing mistakes. */
export function similar(graph, text) {
  const wanted = text.toLowerCase().replace(/^.*[.:#]/, '');
  const limit = wanted.length < 5 ? 1 : 2;
  const close = [];
  for (const { name } of graph.db.prepare('SELECT DISTINCT name FROM symbols ORDER BY name').all()) {
    if (Math.abs(name.length - wanted.length) > limit) continue;
    const typos = distance(name.toLowerCase(), wanted);
    if (typos <= limit) close.push([typos, name]);
  }
  return close.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).slice(0, 3).map(([, name]) => graph.named(name)[0]);
}

/** The best few symbols for a question, without overlaps such as a class and its own method. */
export function seeds(graph, text) {
  const picked = [];
  for (const s of search(graph, text, 12, 0.6)) {
    if (s.kind === 'constructor') continue;
    const overlaps = picked.some((p) => p.file_id === s.file_id && p.start_line <= s.end_line && s.start_line <= p.end_line);
    if (!overlaps && picked.push(s) === 3) break;
  }
  return picked.map((symbol) => ({ symbol }));
}

/**
 * Turn what the user typed into files or symbols.
 * @returns {{file: object} | {symbol: object} | {candidates: object[]} | {close: object[]}}
 */
export function lookup(graph, text, cwd = '') {
  const wanted = text.trim().replaceAll('\\', '/').replace(/^\.\//, '');
  const asFile = (p) => {
    if (p.startsWith('/')) return graph.paths.get(p.slice(1));
    const exact = graph.paths.get(cwd ? `${cwd}/${p}` : p) ?? graph.paths.get(p);
    if (exact || !/\.\w+$/.test(p)) return exact;
    const ends = [...graph.paths.values()].filter((f) => f.path.endsWith(`/${p}`));
    return ends.length === 1 ? ends[0] : null;
  };
  const file = asFile(wanted);
  if (file) return { file };

  const [, path, rest] = /^(.+\.\w+):([^:]+)$/.exec(wanted) ?? [null, null, wanted];
  const scope = path && asFile(path);
  if (path && !scope) return { close: [] };
  const [, parent, name] = /^(?:(\w+)(?:\.|#|::))?([\w$]+)(?:\(\))?$/.exec(rest) ?? [];
  if (!name) return { close: [] };
  let hits = graph.sql.named.all(name).filter((s) => (!parent || s.parent === parent) && (!scope || s.file_id === scope.id));
  if (hits.some((s) => s.name === name)) hits = hits.filter((s) => s.name === name);
  if (hits.some((s) => s.kind !== 'constructor')) hits = hits.filter((s) => s.kind !== 'constructor');
  // Overloads share a name, parent and file, so any one of them will do.
  hits = [...new Map(hits.reverse().map((s) => [`${s.file_id} ${s.parent}`, s])).values()].reverse();
  const real = hits.filter((s) => !graph.files.get(s.file_id).is_test);
  if (real.length) hits = real;
  if (hits.length === 1) return { symbol: hits[0] };
  if (hits.length) return { candidates: hits };
  const close = similar(graph, name);
  return { close: close.length ? close : find(graph, name, 3) };
}

const VERBS = {
  call: ['calls', 'is called by'], use: ['passes along', 'is passed along by'], type: ['uses the type', 'is used as a type by'],
  inherit: ['extends', 'is extended by'], import: ['imports', 'is imported by'], member: ['has the member', 'is a member of'],
};

/** Shortest chain between two lookups, as a list of steps, or null. */
export function connect(graph, a, b, maxSteps = 5) {
  // "A reaches B" is worth more than "something uses both", and a shared type says least.
  const tests = [a, b].some((x) => graph.files.get(x.file?.id ?? x.symbol.file_id).is_test);
  // Those weaker links are only looked for nearby: in a large repository everything shares something.
  for (const way of [{ only: 0 }, { only: 1 }, { near: true }, { near: true, types: true }]) {
    const steps = chain(graph, a, b, way.near ? 2 : maxSteps, { ...way, tests });
    if (steps) return steps;
  }
  return null;
}

function chain(graph, a, b, maxSteps, { only, types = false, tests }) {
  const S = (s) => `s${s.id}`;
  const F = (f) => `f${f}`;
  const nodes = (x) => (x.file ? [F(x.file.id), ...graph.symbolsIn(x.file.id).map(S)] : [S(x.symbol), ...graph.members(x.symbol).map(S)]);
  const goal = new Set(nodes(b));
  const cameFrom = new Map(nodes(a).map((n) => [n, null]));
  let edge = [...cameFrom.keys()];
  if (edge.some((n) => goal.has(n))) return [];

  function* neighbours(node) {
    const id = Number(node.slice(1));
    const owner = (ref) => (ref.from_id ? `s${ref.from_id}` : F(ref.file_id));
    if (node[0] === 's') {
      const symbol = graph.symbol(id);
      if (only !== 1) for (const { ref, to, likely } of graph.outgoing({ symbol })) yield [S(to), ref.kind, 0, ref, likely];
      if (only !== 0) for (const { ref, likely } of graph.incoming(symbol).links) yield [owner(ref), ref.kind, 1, ref, likely];
      const at = { file_id: symbol.file_id, line: symbol.start_line };
      if (only !== 1) for (const m of graph.members(symbol)) yield [S(m), 'member', 0, { file_id: m.file_id, line: m.start_line }, false];
      if (symbol.parent && only !== 0) {
        const type = graph.enclosingType({ from_id: id, file_id: symbol.file_id });
        if (type) yield [S(type), 'member', 1, at, false];
      }
    } else {
      if (only !== 1) {
        for (const { ref, to, likely } of graph.outgoing({ fileId: id })) yield [S(to), ref.kind, 0, ref, likely];
        for (const r of graph.sql.imports.all(id)) for (const f of graph.importTargets(r)) yield [F(f), 'import', 0, r, false];
      }
      if (only !== 0) for (const { file, line } of graph.importers(id)) yield [F(file.id), 'import', 1, { file_id: file.id, line }, false];
    }
  }

  for (let step = 0; step < maxSteps && edge.length; step++) {
    const next = [];
    for (const node of edge) {
      for (const [to, kind, reverse, at, likely] of neighbours(node)) {
        if (cameFrom.has(to) || (kind === 'type' && !types)) continue;
        if (only !== undefined && reverse !== only) continue;
        if (!tests && graph.files.get(at.file_id).is_test) continue;
        cameFrom.set(to, { node, verb: VERBS[kind][reverse], at, likely });
        if (goal.has(to)) {
          const steps = [];
          for (let n = to; cameFrom.get(n); n = cameFrom.get(n).node) steps.unshift({ to: n, ...cameFrom.get(n) });
          return steps;
        }
        next.push(to);
      }
    }
    edge = next;
  }
  return null;
}

/** The name and place of a chain node. */
export function describe(graph, node) {
  const id = Number(node.slice(1));
  if (node[0] === 'f') return graph.files.get(id).path;
  const s = graph.symbol(id);
  return `${label(s)} (${graph.files.get(s.file_id).path}:${s.start_line})`;
}
