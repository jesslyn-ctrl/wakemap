// Fits a ranked reading list into a token budget and formats it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { label } from './query.js';
import { rank } from './rank.js';

export const CHARS_PER_TOKEN = 3.5;
export const MIN_BUDGET = 200;
export const DEFAULT_BUDGET = 1200;
const SOURCE_SHARE = 0.6; // of the budget, so there is always room for what to read next

export const estimate = (text) => Math.ceil(text.length / CHARS_PER_TOKEN);
const short = (text, max) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);

function linesOf(root, path) {
  try {
    const rows = readFileSync(join(root, path), 'utf8').split('\n');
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

/**
 * @param {object[]} targets lookups, most important first
 * @returns {{text: string, data: object}}
 */
export function brief(graph, root, targets, { budget = DEFAULT_BUDGET, history, session, skipped = 0 }) {
  const { items, ambiguous } = rank(graph, targets, { history: history.status !== 'unavailable' });
  const maxChars = Math.floor(budget * CHARS_PER_TOKEN);
  const out = [];
  let used = 0;
  const cost = (rows) => rows.reduce((n, r) => n + r.length + 1, 0);
  const push = (...rows) => { out.push(...rows); used += cost(rows); };
  const footer = (left) => {
    const parts = [`~${budget} of ${budget} tokens`]; // the real figure is never longer
    if (left) parts.push(`${left} lower-ranked items left out`);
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

  let shown = 0;
  for (const item of items) {
    const s = item.symbol;
    const end = s ? s.end_line : graph.paths.get(item.path)?.lines ?? linesOf(root, item.path).length;
    if (!end) { shown++; continue; } // listed by history but empty or gone from disk
    const row = `${item.path}:${s ? s.start_line : 1}-${end}  ${s ? short(s.signature, 90) : 'file'}  ${item.reasons.join('; ')}`;
    const rows = data.next.length ? [row] : ['', 'read next', row];
    if (cost(rows) > room()) break;
    push(...rows);
    shown++;
    data.next.push({ path: item.path, start: s ? s.start_line : 1, end, name: s ? label(s) : null, signature: s?.signature ?? null, score: Number(item.score.toFixed(3)), reasons: item.reasons });
  }

  const left = items.length - shown;
  let last = footer(left);
  const total = Math.ceil((used + 1 + last.length) / CHARS_PER_TOKEN);
  last = last.replace(`~${budget}`, `~${total}`);
  Object.assign(data, { tokens: total, budget, leftOut: left, history, unclearReferences: ambiguous, filesSkipped: skipped });
  return { text: [...out, '', last].join('\n'), data };
}
