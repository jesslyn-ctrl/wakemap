// Adds the skill and a copy of the program to the AI tools on this machine, and removes them again.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { cacheDir } from './store.js';
import { hashText } from './parse.js';
import { onPath, readText } from './scan.js';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const SKILL = join(HERE, 'skills', 'wakemap', 'SKILL.md');
const PROGRAM = ['bin', 'src', 'vendor', 'package.json', 'LICENSE'];
const LIST = 'files.json'; // what we copied, with checksums
const NPX = 'npx github:jesslyn-ctrl/wakemap';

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
  ].map((p) => ({ ...p, file: join(p.skills, 'wakemap', 'SKILL.md'), app: join(p.skills, 'wakemap', 'app') }));
}

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
const checksum = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** The program's files and their checksums, as the text of LIST. */
function programList() {
  const all = PROGRAM.flatMap((name) => (/^[a-z]+$/.test(name)
    ? readdirSync(join(HERE, name), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(HERE.length).replaceAll('\\', '/'))
    : [name]));
  return `${JSON.stringify(Object.fromEntries(all.sort().map((f) => [f, checksum(join(HERE, f))])), null, 1)}\n`;
}

/** What is in `app`: null when it is not there, `mine` when every file is as we wrote it. */
function inspect(app) {
  if (!existsSync(app)) return null;
  try {
    const list = readFileSync(join(app, LIST), 'utf8');
    const files = Object.entries(JSON.parse(list)).filter(([f]) => !f.split(/[\\/]/).includes('..'));
    const there = files.filter(([f]) => existsSync(join(app, f)));
    return { list, files: files.map(([f]) => f), whole: there.length === files.length, mine: there.every(([f, sum]) => checksum(join(app, f)) === sum) };
  } catch { return { mine: false }; }
}

const removeIfEmpty = (dir) => { try { rmdirSync(dir); } catch { /* still in use */ } };

function removeProgram(app, { files }) {
  const dirs = new Set([app]);
  for (const f of [...files, LIST]) {
    rmSync(join(app, f), { force: true });
    for (let d = dirname(f); d !== '.'; d = dirname(d)) dirs.add(join(app, d));
  }
  [...dirs].sort((a, b) => b.length - a.length).forEach(removeIfEmpty);
}

function copyProgram(app, list) {
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, LIST), list); // first, so that a copy cut short can still be repaired or removed
  for (const f of Object.keys(JSON.parse(list))) {
    mkdirSync(dirname(join(app, f)), { recursive: true });
    copyFileSync(join(HERE, f), join(app, f));
  }
}

/** Call the copy in `app` by its full path, so that nothing has to be on the PATH. */
function withPath(text, app) {
  const command = `node "${join(app, 'bin', 'wakemap').replaceAll('\\', '/')}" `;
  return text.replace(/(`|^ {4})wakemap (?=brief|find|why)/gm, (_, before) => before + command);
}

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

/** Whether plain `wakemap` works in a new terminal. npx adds a folder to the PATH for its own run only. */
function installedGlobally() {
  const path = (process.env.PATH ?? '').split(delimiter).filter((d) => !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(d)).join(delimiter);
  return onPath('wakemap', path) !== null;
}

function printSnippet({ print, warn }) {
  if (installedGlobally()) { print(AGENTS_MD); return 0; }
  const copy = places().find((p) => inspect(p.app)?.mine);
  if (!copy) {
    print(AGENTS_MD);
    warn('Note: this needs the wakemap command. Run: npm install -g github:jesslyn-ctrl/wakemap');
    return 0;
  }
  print(withPath(AGENTS_MD, copy.app));
  warn('Note: the path above is for this computer. Put it in your personal instructions, such as ~/.codex/AGENTS.md, not in a shared project.');
  return 0;
}

export async function install(options, io) {
  const { print, warn } = io;
  if (options['agents-md']) return printSnippet(io);
  if (!existsSync(SKILL)) { warn(`This copy belongs to a skill and cannot install itself. Run: ${NPX} install`); return 1; }
  const found = places().filter((p) => p.tools.length);
  if (!found.length) {
    warn('Found no Claude Code, Codex or Gemini CLI here. For any other agent, run: npm install -g github:jesslyn-ctrl/wakemap, then: wakemap install --agents-md');
    return 1;
  }
  const list = programList();
  const skill = readText(SKILL);
  const todo = [];
  for (const p of found) {
    const now = read(p.file);
    const app = inspect(p.app);
    const wanted = sign(withPath(skill, p.app));
    const folder = dirname(p.file);
    const who = p.tools.join(' and ');
    if ((now !== null && !owned(now)) || (app && !app.mine)) print(`left alone  ${folder}  (edited, or not written by wakemap)`);
    else if (now === wanted && app?.whole && app.list === list) print(`up to date  ${folder}  (${who})`);
    else { print(`${now === null ? 'will add   ' : 'will update'} ${folder}  (${who}: the skill and its program, about 5 MB)`); todo.push({ ...p, wanted, old: app }); }
  }
  if (todo.length) {
    const stop = await confirm(options, 'Write these files?', io);
    if (stop !== null) return stop;
    for (const { file, app, old, wanted } of todo) {
      if (old) removeProgram(app, old);
      copyProgram(app, list);
      writeFileSync(file, wanted);
    }
    print('Done. Start a new session in each tool to pick up the skill.');
  }
  if (found.some((p) => p.tools.includes('Codex'))) {
    print(`Codex tip: it often prefers its own searches. Start a request with $wakemap, or add the output of "${installedGlobally() ? 'wakemap' : NPX} install --agents-md" to your AGENTS.md.`);
  }
  return 0;
}

/** Delete only our own index files: WAKEMAP_CACHE may point at a folder with other things in it. */
function clearCache(dir) {
  for (const name of readdirSync(dir)) if (/^[0-9a-f]{16}\.db(-wal|-shm)?$/.test(name)) rmSync(join(dir, name));
  removeIfEmpty(dir);
}

export async function uninstall(options, io) {
  const { print } = io;
  const todo = [];
  for (const p of places()) {
    const now = read(p.file);
    const app = inspect(p.app);
    if (now === null && !app) continue;
    const folder = dirname(p.file);
    if ((now === null || owned(now)) && (!app || app.mine)) { print(`will remove ${folder}`); todo.push({ ...p, old: app }); } else print(`left alone  ${folder}  (edited, or not written by wakemap)`);
  }
  const cache = options.cache && existsSync(cacheDir()) ? cacheDir() : null;
  if (cache) print(`will remove the index files in ${cache}`);
  if (!todo.length && !cache) { print('Nothing to remove.'); return 0; }
  const stop = await confirm(options, 'Remove these?', io);
  if (stop !== null) return stop;
  for (const { file, skills, app, old } of todo) {
    rmSync(file, { force: true });
    if (old) removeProgram(app, old);
    removeIfEmpty(dirname(file));
    removeIfEmpty(skills);
    if (dirname(skills).endsWith('.agents')) removeIfEmpty(dirname(skills));
  }
  if (cache) clearCache(cache);
  print('Done.');
  return 0;
}
