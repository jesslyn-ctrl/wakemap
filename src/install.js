// Adds the skill to the AI tools on this machine, and removes it again.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { cacheDir } from './store.js';
import { hashText } from './parse.js';

const SKILL = new URL('../skills/wakemap/SKILL.md', import.meta.url);

const AGENTS_MD = `## Wakemap

Before editing code you have not read, run \`wakemap brief <file | symbol | question> --session <id>\`.
It prints the target's source, its callers, its tests, and files that usually change with it, each with a line range and a reason.

- Pick one short random session id per conversation. Use \`--fresh\` if a brief says "shown earlier" but you can no longer see the code.
- \`wakemap find <text>\` locates a symbol. \`wakemap why <A> <B>\` shows how two things connect.
- Lines marked \`likely\` are guesses. Use plain search for exact text, and before renaming or deleting something.`;

/** The last line of an installed file proves that we wrote it and nobody has edited it since. */
const sign = (text) => `${text}\n<!-- installed by wakemap ${hashText(text)} -->\n`;

function owned(content) {
  const m = /^([^]*)\n<!-- installed by wakemap (\w+) -->\n$/.exec(content);
  return Boolean(m) && hashText(m[1]) === m[2];
}

function places() {
  const home = homedir();
  const claude = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude');
  const shared = [existsSync(join(home, '.codex')) && 'Codex', existsSync(join(home, '.gemini')) && 'Gemini CLI'].filter(Boolean);
  return [
    { tools: existsSync(claude) ? ['Claude Code'] : [], skills: join(claude, 'skills') },
    { tools: shared, skills: join(home, '.agents', 'skills') },
  ].map((p) => ({ ...p, file: join(p.skills, 'wakemap', 'SKILL.md') }));
}

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);

async function ask(question) {
  const io = createInterface({ input: process.stdin, output: process.stdout });
  try { return /^y(es)?$/i.test((await io.question(`${question} [y/N] `)).trim()); } finally { io.close(); }
}

/** Decide whether to go ahead. Returns an exit code to stop with, or null to continue. */
async function confirm(options, question, { print, warn }) {
  if (options['dry-run']) { print('Dry run: nothing was changed.'); return 0; }
  if (options.yes) return null;
  if (!process.stdin.isTTY || !process.stdout.isTTY) { warn('Nothing was changed. Run again with --yes to go ahead.'); return 2; }
  if (await ask(question)) return null;
  print('Nothing was changed.');
  return 0;
}

const onPath = () => (process.env.PATH ?? '').split(delimiter).some((d) => d && existsSync(join(d, 'wakemap')));

export async function install(options, io) {
  const { print, warn } = io;
  if (options['agents-md']) { print(AGENTS_MD); return 0; }
  const wanted = sign(readFileSync(SKILL, 'utf8'));
  const found = places().filter((p) => p.tools.length);
  if (!found.length) {
    warn('Found no Claude Code, Codex or Gemini CLI here. For any other agent, run: wakemap install --agents-md');
    return 1;
  }
  const todo = [];
  for (const p of found) {
    const now = read(p.file);
    const who = p.tools.join(' and ');
    if (now === wanted) print(`up to date  ${p.file}  (${who})`);
    else if (now !== null && !owned(now)) print(`left alone  ${p.file}  (edited, or not written by wakemap)`);
    else { print(`${now === null ? 'will add   ' : 'will update'} ${p.file}  (${who})`); todo.push(p); }
  }
  if (todo.length) {
    const stop = await confirm(options, 'Write these files?', io);
    if (stop !== null) return stop;
    for (const { file } of todo) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, wanted);
    }
    print('Done. Start a new session in each tool to pick up the skill.');
  }
  if (found.some((p) => p.tools.includes('Codex'))) {
    print('Codex tip: it often prefers its own searches. Start a request with $wakemap, or add the output of "wakemap install --agents-md" to your AGENTS.md.');
  }
  if (!onPath()) warn('Note: the wakemap command is not on your PATH, and the skill needs it. Run: npm install -g github:jesslyn-ctrl/wakemap');
  return 0;
}

/** Delete only our own index files: WAKEMAP_CACHE may point at a folder with other things in it. */
function clearCache(dir, removeIfEmpty) {
  for (const name of readdirSync(dir)) if (/^[0-9a-f]{16}\.db(-wal|-shm)?$/.test(name)) rmSync(join(dir, name));
  removeIfEmpty(dir);
}

export async function uninstall(options, io) {
  const { print } = io;
  const todo = [];
  for (const p of places()) {
    const now = read(p.file);
    if (now === null) continue;
    if (owned(now)) { print(`will remove ${p.file}`); todo.push(p); } else print(`left alone  ${p.file}  (edited, or not written by wakemap)`);
  }
  const cache = options.cache && existsSync(cacheDir()) ? cacheDir() : null;
  if (cache) print(`will remove the index files in ${cache}`);
  if (!todo.length && !cache) { print('Nothing to remove.'); return 0; }
  const stop = await confirm(options, 'Remove these?', io);
  if (stop !== null) return stop;
  const removeIfEmpty = (dir) => { try { rmdirSync(dir); } catch { /* still in use */ } };
  for (const { file, skills } of todo) {
    rmSync(file);
    removeIfEmpty(dirname(file));
    removeIfEmpty(skills);
    if (dirname(skills).endsWith('.agents')) removeIfEmpty(dirname(skills));
  }
  if (cache) clearCache(cache, removeIfEmpty);
  print('Done.');
  return 0;
}
