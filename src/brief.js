// Fits a ranked reading list into a token budget and formats it.
import { join } from 'node:path';
import { readText } from './scan.js';
import { label } from './query.js';
import { rank } from './rank.js';
import { lineNames, mentionLines, mentions, searchNames } from './mentions.js';

export const CHARS_PER_TOKEN = 3.5;
export const MIN_BUDGET = 200;
export const DEFAULT_BUDGET = 2500;
const SOURCE_SHARE = 0.6; // of the budget, so there is always room for what to read next
const ALSO_SHARE = 0.2; // of the budget, for paths alone
const LINE_SHARE = 0.2; // of the budget, for single lines that name the target
const CODE_SCORE = 0.5; // items below this are too weakly linked for their code to be worth the room
const MIN_GROUP = 3; // helpers that share a line
const MAX_GROUP = 240; // characters of names on that line

export const estimate = (text) => Math.ceil(text.length / CHARS_PER_TOKEN);
const short = (text, max) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);

function linesOf(root, path) {
  try {
    const rows = readText(join(root, path)).split('\n');
    if (rows.at(-1) === '') rows.pop();
    return rows;
  } catch { return []; }
}

function describeTarget(graph, target) {
  if (target.file) {
    const { file } = target;
    return { path: file.path, start: 1, end: file.lines, name: file.path, title: 'file', hash: file.hash, key: file.path,
      members: graph.symbolsIn(file.id).filter((s) => !s.parent || !['method', 'constructor'].includes(s.kind)) };
  }
  const s = target.symbol;
  const { path } = graph.files.get(s.file_id);
  return { path, start: s.start_line, end: s.end_line, name: label(s), title: s.signature, hash: s.hash,
    key: `${path}#${label(s)}#${s.kind}`, members: graph.members(s) };
}

const span = (s) => (s.start_line === s.end_line ? `${s.start_line}` : `${s.start_line}-${s.end_line}`);

/** Join helpers from one file with one reason into groups; every other item stays alone. Keeps the order of first appearance. */
function grouped(items) {
  const keyOf = (i) => (i.helper ? `${i.path}\0${i.reasons[0]}` : null);
  const sizes = Map.groupBy(items, keyOf);
  const open = new Map();
  const out = [];
  for (const item of items) {
    const key = keyOf(item);
    if (key === null || sizes.get(key).length < MIN_GROUP) { out.push({ items: [item] }); continue; }
    const text = `${label(item.symbol)}:${span(item.symbol)}`;
    let group = open.get(key);
    if (!group || group.text.length + text.length + 2 > MAX_GROUP) {
      open.set(key, group = { items: [], text: '' });
      out.push(group);
    }
    group.text += (group.text && ', ') + text;
    group.items.push(item);
  }
  return out;
}

/**
 * @param {object[]} targets lookups, most important first
 * @param {string} options.asked the request as typed, for names that are not symbols
 * @param {boolean} options.code false leaves out the code and lines that fill the rest of the budget
 * @returns {{text: string, data: object}}
 */
export function brief(graph, root, targets, { budget = DEFAULT_BUDGET, history, session, skipped = 0, asked = '', code = true }) {
  const inText = mentions(root, searchNames(graph, targets));
  const { items, ambiguous } = rank(graph, targets, { history: history.status !== 'unavailable', inText });
  const maxChars = Math.floor(budget * CHARS_PER_TOKEN);
  const out = [];
  let used = 0;
  const cost = (rows) => rows.reduce((n, r) => n + r.length + 1, 0);
  const push = (...rows) => { out.push(...rows); used += cost(rows); };
  const footer = (left) => {
    const parts = [`~${budget} of ${budget} tokens`]; // the real figure is never longer
    if (left) parts.push(`${left} lower-ranked items without detail`);
    parts.push(`history: ${history.status}${history.reason ? ` (${history.reason})` : ''}`);
    if (ambiguous) parts.push(`${ambiguous} unclear references not shown`);
    if (skipped) parts.push(`${skipped} files skipped`);
    return parts.join(' | ');
  };
  const room = () => maxChars - used - footer(items.length).length - 2;

  const data = { targets: [], next: [] };
  let sourceLeft = Math.floor(maxChars * SOURCE_SHARE);
  for (const target of targets) {
    const t = describeTarget(graph, target);
    const place = `${t.path}:${t.start}-${t.end}`;
    const state = session.state(t.key, t.hash);
    const entry = { path: t.path, start: t.start, end: t.end, name: t.name, state };
    if (state === 'same') {
      const row = `shown earlier, unchanged: ${place}  ${t.name}  (--fresh to show again)`;
      if (cost([row]) > room()) break;
      push(row);
      data.targets.push(entry);
      continue;
    }
    const title = `target  ${place}  ${short(t.title, 160)}${state === 'changed' ? '  (changed since last shown)' : ''}`;
    if (out.length && cost([title]) > room()) break;
    push(title);
    const source = linesOf(root, t.path).slice(t.start - 1, t.end);
    const limit = Math.min(sourceLeft, room());
    if (cost(source) <= limit) {
      push(...source);
      sourceLeft -= cost(source);
      entry.source = source.join('\n');
      session.record(t.key, t.hash);
    } else {
      const note = `  too long to show (${t.end - t.start + 1} lines)`;
      if (cost([note]) <= room()) push(note);
      entry.outline = [];
      entry.membersLeftOut = 0;
      const more = (n) => `  ... and ${n} more members`;
      let spent = 0;
      for (const [i, m] of t.members.entries()) {
        const where = t.path === graph.files.get(m.file_id).path ? '' : `${graph.files.get(m.file_id).path}:`;
        const row = `  ${where}${m.start_line}-${m.end_line}  ${short(m.signature, 90)}`;
        if (spent + cost([row, more(t.members.length)]) > Math.min(limit, room() + spent)) {
          if (cost([more(t.members.length - i)]) <= room()) push(more(t.members.length - i));
          entry.membersLeftOut = t.members.length - i;
          break;
        }
        push(row);
        spent += cost([row]);
        entry.outline.push({ start: m.start_line, end: m.end_line, name: label(m), signature: m.signature });
      }
    }
    data.targets.push(entry);
  }

  // Files worth knowing about that get a path but no detail.
  const known = new Set(targets.map((t) => (t.file ?? graph.files.get(t.symbol.file_id)).path));
  const alsoLimit = Math.floor(maxChars * ALSO_SHARE);
  const tail = (rest) => {
    const listed = new Set([...known, ...data.next.map((n) => n.path)]);
    const rows = [];
    const picked = [];
    let left = Math.min(alsoLimit, room() - 1);
    for (const [title, why, paths] of [['also related: ', 'related', rest.map((i) => i.path)], ['also mentioned in: ', 'text', inText.map((m) => m.path)]]) {
      const fresh = [];
      left -= title.length + 1;
      for (const path of paths) {
        if (listed.has(path)) continue;
        if (path.length + 2 > left) break;
        left -= path.length + 2;
        listed.add(path);
        fresh.push(path);
        picked.push({ path, why });
      }
      if (fresh.length) rows.push(title + fresh.join(', '));
    }
    return { rows, picked };
  };
  const reserve = cost(tail(items).rows);

  const units = grouped(items);
  let shown = 0;
  const entry = (item, s, end) => ({ path: item.path, start: s ? s.start_line : 1, end, name: s ? label(s) : null, signature: s?.signature ?? null, score: Number(item.score.toFixed(3)), reasons: item.reasons });
  for (const { items: [item, ...others], text } of units) {
    const s = item.symbol;
    const end = s ? s.end_line : graph.paths.get(item.path)?.lines ?? linesOf(root, item.path).length;
    if (!end) { shown++; continue; } // listed by history but empty or gone from disk
    const row = others.length ? `${item.path}  ${item.reasons[0]}: ${text}` : `${item.path}:${s ? s.start_line : 1}-${end}  ${s ? short(s.signature, 90) : 'file'}  ${item.reasons.join('; ')}`;
    const rows = data.next.length ? [row] : ['', 'read next', row];
    if (cost(rows) > room() - reserve) break;
    push(...rows);
    shown++;
    data.next.push(entry(item, s, end), ...others.map((o) => entry(o, o.symbol, o.symbol.end_line)));
  }

  // What is left of the budget goes to lines that name the target, then to code the agent would otherwise open next.
  const fill = () => {
    const ranges = data.targets.filter((t) => t.source !== undefined || t.state === 'same').map((t) => ({ ...t }));
    const covers = (path, start, end = start) => ranges.some((r) => r.path === path && r.start <= end && start <= r.end);
    data.lines = [];
    data.code = [];
    const names = lineNames(targets, asked);
    let linesLeft = Math.floor(maxChars * LINE_SHARE);
    for (const hit of mentionLines(root, names, [...known, ...inText.map((m) => m.path)])) {
      if (covers(hit.path, hit.line)) continue;
      const rows = [...(data.lines.length ? [] : ['', `other lines with ${names.join(' or ')}`]), `${hit.path}:${hit.line}: ${short(hit.text, 120)}`];
      if (cost(rows) > Math.min(linesLeft, room())) break;
      push(...rows);
      linesLeft -= cost(rows);
      data.lines.push(hit);
    }
    for (const { symbol: s, path, score } of items) {
      if (!s || score < CODE_SCORE || covers(path, s.start_line, s.end_line)) continue;
      const key = `${path}#${label(s)}#${s.kind}`;
      if (session.state(key, s.hash) === 'same') continue;
      const source = linesOf(root, path).slice(s.start_line - 1, s.end_line);
      const rows = [...(data.code.length ? [] : ['', 'code of the items above']), `${path}:${s.start_line}-${s.end_line}`, ...source];
      if (!source.length || cost(rows) > room()) continue;
      push(...rows);
      session.record(key, s.hash);
      const piece = { path, start: s.start_line, end: s.end_line, name: label(s), source: source.join('\n') };
      data.code.push(piece);
      ranges.push(piece);
    }
  };

  const rest = units.slice(shown).flatMap((u) => u.items);
  const also = tail(rest);
  if (also.rows.length) push('', ...also.rows);
  data.also = also.picked;

  if (code) fill();
  const left = rest.length;
  let last = footer(left);
  const total = Math.ceil((used + 1 + last.length) / CHARS_PER_TOKEN);
  last = last.replace(`~${budget}`, `~${total}`);
  Object.assign(data, { tokens: total, budget, leftOut: left, history, unclearReferences: ambiguous, filesSkipped: skipped });
  return { text: [...out, '', last].join('\n'), data };
}
