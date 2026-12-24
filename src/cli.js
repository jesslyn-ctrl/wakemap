import { parseArgs } from 'node:util';
import { relative, resolve } from 'node:path';
import { findRoot, realPath } from './scan.js';
import { openStore } from './store.js';
import { refresh } from './refresh.js';
import { Graph } from './resolve.js';
import { find, lookup, seeds, similar, connect, describe } from './query.js';
import { loadHistory, changesWith } from './history.js';
import { openSession } from './session.js';
import { brief, DEFAULT_BUDGET, MIN_BUDGET } from './brief.js';

const HELP = `wakemap: what to read, and what else will move, before you edit

  wakemap brief <file | symbol | question>   a short reading list for a change
      --budget N      token limit (default ${DEFAULT_BUDGET}, minimum ${MIN_BUDGET})
      --session ID    do not repeat code already shown to this ID
      --fresh         show it again anyway
      --no-history    ignore git history
      --json          print data instead of text
  wakemap find <text> [--limit N]            locate symbols
  wakemap why <A> <B>                        how two symbols or files connect

  wakemap install [--yes] [--dry-run]        add the skill to your AI tools
  wakemap install --agents-md                print a snippet for any other agent
  wakemap uninstall [--yes] [--cache]        remove it again

Name one symbol among several with Parent.name or path:name.
All commands accept -C <dir>. Exit codes: 0 ok, 1 not found, 2 unclear or wrong usage.`;

const OPTIONS = {
  help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' }, dir: { type: 'string', short: 'C' },
  budget: { type: 'string' }, session: { type: 'string' }, fresh: { type: 'boolean' }, 'no-history': { type: 'boolean' }, json: { type: 'boolean' },
  limit: { type: 'string' }, yes: { type: 'boolean', short: 'y' }, 'dry-run': { type: 'boolean' }, 'agents-md': { type: 'boolean' }, cache: { type: 'boolean' },
};

class Stop extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function number(text, name, fallback, min) {
  if (text === undefined) return fallback;
  const n = Number(text);
  if (!Number.isInteger(n) || n < min) throw new Stop(2, `--${name} needs a whole number of at least ${min}`);
  return n;
}

/** Rewrite a full path inside the repository as /path/from/root, which `lookup` understands. */
export function fromRoot(root, text, windows = process.platform === 'win32') {
  const plain = (s) => (windows ? s.replaceAll('\\', '/') : s);
  const same = (s) => (windows ? s.toLowerCase() : s);
  const [base, given] = [`${plain(root)}/`, plain(text.trim())];
  return same(given).startsWith(same(base)) ? given.slice(base.length - 1) : text;
}

const place = (graph, s) => `${graph.files.get(s.file_id).path}:${s.start_line}-${s.end_line}`;
const line = (graph, s) => `${place(graph, s)}  ${s.kind}  ${s.parent ? `[${s.parent}] ` : ''}${s.signature}`;

function choices(graph, text, candidates) {
  const list = candidates.slice(0, 10).map((s) => `  ${line(graph, s)}`).join('\n');
  const more = candidates.length > 10 ? `\n  ... and ${candidates.length - 10} more` : '';
  return new Stop(2, `"${text}" matches ${candidates.length} symbols. Use Parent.name or path:name:\n${list}${more}`);
}

function one(graph, text, cwd) {
  const hit = lookup(graph, text, cwd);
  if (hit.candidates) throw choices(graph, text, hit.candidates);
  if (hit.close) {
    const close = hit.close.length ? ` Close names:\n${hit.close.map((s) => `  ${line(graph, s)}`).join('\n')}` : '';
    throw new Stop(1, `Nothing named "${text}".${close}`);
  }
  return hit;
}

async function query(command, args, options, print) {
  const dir = resolve(options.dir ?? '.');
  let root;
  try { root = findRoot(dir); } catch { throw new Stop(2, `No such folder: ${dir}`); }
  const cwd = relative(root, realPath(dir)).replaceAll('\\', '/');
  if (command !== 'find') args = args.map((text) => fromRoot(root, text));
  const db = openStore(root);
  try {
    await refresh(db, root);
    const graph = new Graph(db);

    if (command === 'find') {
      const limit = number(options.limit, 'limit', 10, 1);
      const hits = find(graph, args.join(' '), limit);
      if (!hits.length) {
        const close = similar(graph, args.join(' ')).map((s) => `\n  ${line(graph, s)}`).join('');
        throw new Stop(1, `Nothing matches "${args.join(' ')}". ${close ? `Close names:${close}` : 'Try a plain text search.'}`);
      }
      return print(hits.map((s) => line(graph, s)).join('\n'));
    }

    if (command === 'why') {
      const [a, b] = args.map((text) => one(graph, text, cwd));
      const chain = connect(graph, a, b);
      const rows = [];
      if (!chain) rows.push('no link found');
      else if (!chain.length) rows.push('one contains the other');
      else {
        rows.push(describe(graph, chain[0].node));
        for (const step of chain) {
          rows.push(`  ${step.likely ? 'likely ' : ''}${step.verb} ${describe(graph, step.to)}  at ${graph.files.get(step.at.file_id).path}:${step.at.line}`);
        }
      }
      await loadHistory(db, root);
      const [from, to] = [a, b].map((x) => x.file ?? graph.files.get(x.symbol.file_id));
      const pair = changesWith(db, from.path).find((p) => p.path === to.path);
      if (pair) rows.push(`${to.path} changed in ${pair.together} of ${pair.total} commits that touched ${from.path}`);
      return print(rows.join('\n'));
    }

    const text = args.join(' ');
    const budget = number(options.budget, 'budget', DEFAULT_BUDGET, MIN_BUDGET);
    const hit = lookup(graph, text, cwd);
    if (hit.candidates) throw choices(graph, text, hit.candidates);
    let targets = [hit];
    if (hit.close) {
      targets = seeds(graph, text);
      if (!targets.length) {
        const close = hit.close.map((s) => `\n  ${line(graph, s)}`).join('');
        throw new Stop(1, `Nothing matches "${text}". ${close ? `Close names:${close}` : 'Try a plain text search.'}`);
      }
    }
    const history = options['no-history'] ? { status: 'unavailable', reason: 'turned off' } : await loadHistory(db, root);
    const session = openSession(db, options.session, { fresh: options.fresh });
    const skipped = db.prepare("SELECT count(*) n FROM files WHERE status IN ('skipped', 'failed')").get().n;
    const result = brief(graph, root, targets, { budget, history, session, skipped, asked: text });
    return print(options.json ? JSON.stringify(result.data) : result.text);
  } finally {
    db.close();
  }
}

/** @returns {Promise<number>} the exit code */
export async function main(argv, { print = console.log, warn = console.error } = {}) {
  try {
    let parsed;
    try {
      parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
    } catch (error) { throw new Stop(2, error.message); }
    const { values, positionals: [command, ...args] } = parsed;
    if (values.version) {
      const { default: pkg } = await import('../package.json', { with: { type: 'json' } });
      print(pkg.version);
      return 0;
    }
    if (values.help || !command) { print(HELP); return command || values.help ? 0 : 2; }
    if (command === 'install' || command === 'uninstall') {
      const installer = await import('./install.js');
      return await installer[command](values, { print, warn });
    }
    if (!['brief', 'find', 'why'].includes(command)) throw new Stop(2, `Unknown command "${command}". See wakemap --help.`);
    if (command === 'why' ? args.length !== 2 : !args.join('').trim()) throw new Stop(2, `Usage: wakemap ${command} ${command === 'why' ? '<A> <B>' : '<text>'}`);
    await query(command, args, values, print);
    return 0;
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    warn(error.message);
    return error.code;
  }
}
