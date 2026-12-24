// Usage: EVAL_HOME=... node evals/run.mjs --runs 3 [--task id] [--jobs 4] [--set small|large] [--model sonnet] [--name results]
// Starts real Claude Code sessions, with and without the skill, and grades what each leaves behind. This costs tokens.
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { HOME, applyReal, env, git, grade, tasks, workspace } from './lib.mjs';

const { values: o } = parseArgs({ options: {
  runs: { type: 'string', default: '3' }, task: { type: 'string' }, jobs: { type: 'string', default: '4' },
  model: { type: 'string', default: 'sonnet' }, name: { type: 'string', default: 'results' },
  set: { type: 'string', default: 'large' },
} });
const out = join(HOME, `${o.name}.jsonl`);
const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l); return `${r.task} ${r.arm} ${r.run}`; }) : []);
const SKILL = join(HOME, 'skillhome', '.claude', 'skills', 'wakemap', 'SKILL.md'); // written by `wakemap install`
mkdirSync(join(HOME, 'transcripts'), { recursive: true });

const settings = (index) => ({
  autoMemoryEnabled: false,
  sandbox: { // the agent may change only its own copy, and cannot see the answers
    enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
    network: { allowLocalBinding: true },
    filesystem: { allowWrite: [join(HOME, 'gocache'), index], denyRead: [join(HOME, 'clones'), realClones(), join(HOME, 'transcripts')] },
  },
});
function realClones() { return git(join(HOME, 'clones', 'chi'), 'rev-parse', '--show-toplevel').trim().replace(/\/chi$/, ''); }
const OFF = ['WebSearch', 'WebFetch', 'Task', 'CronCreate', 'RemoteTrigger', 'SendMessage', 'ListAgents', 'PushNotification', 'EnterWorktree', 'SavePlugin', 'ScheduleWakeup'];

function session(task, arm, run) {
  const dir = workspace(task, `${arm}-${run}`);
  writeFileSync(join(dir, '.git', 'info', 'exclude'), '.claude/\n');
  if (arm === 'with') {
    mkdirSync(join(dir, '.claude', 'skills', 'wakemap'), { recursive: true });
    copyFileSync(SKILL, join(dir, '.claude', 'skills', 'wakemap', 'SKILL.md'));
  }
  const index = join(dir, '..', 'index'); // empty for every session, so building it counts
  mkdirSync(index);
  const args = ['-p', task.prompt, '--model', o.model, '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence',
    '--allowedTools', 'Bash', // the sandbox is the limit, so no command is refused for lack of a person to ask
    '--permission-mode', 'acceptEdits', '--settings', JSON.stringify(settings(index)), '--disallowedTools', OFF.join(','), '--max-budget-usd', '2', '--output-format', 'stream-json', '--verbose'];
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd: dir, env: { ...env, GOCACHE: join(HOME, 'gocache'), ...(arm === 'with' && { WAKEMAP_CACHE: index }), ...(task.repo === 'flask' && { PYTHONPATH: join(dir, 'src') }), ...(['httpx', 'django'].includes(task.repo) && { PYTHONPATH: dir }) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    const timer = setTimeout(() => child.kill(), 600_000);
    child.on('close', () => {
      clearTimeout(timer);
      writeFileSync(join(HOME, 'transcripts', `${o.name}-${task.id}-${arm}-${run}.jsonl`), text);
      resolve({ dir, events: text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) });
    });
  });
}

function summarize(task, arm, run, { dir, events }) {
  const end = events.findLast((e) => e.type === 'result');
  const calls = events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content.filter((c) => c.type === 'tool_use'));

  const u = end?.usage ?? {};
  let passed;
  let log = '';
  if (task.kind === 'change') {
    applyReal(task, dir);
    ({ passed, log } = grade(task, dir));
  } else if (task.answer) passed = new RegExp(task.answer).test(end?.result ?? '');
  else passed = readFileSync(join(dir, task.file), 'utf8').includes(task.contains);
  if (!passed) writeFileSync(join(HOME, 'transcripts', `${o.name}-${task.id}-${arm}-${run}.log`), log);
  return {
    task: task.id, kind: task.kind, arm, run, passed, ended: end?.subtype ?? 'killed', model: Object.keys(end?.modelUsage ?? {}).join(' '),
    skillListed: events.find((e) => e.subtype === 'init')?.skills?.includes('wakemap') ?? null,
    used: calls.filter((c) => c.name === 'Bash' && /bin\/wakemap"? /.test(c.input.command)).length,
    cost: end?.total_cost_usd ?? null, seconds: Math.round((end?.duration_ms ?? 0) / 1000), turns: end?.num_turns ?? null,
    tokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0), output: u.output_tokens ?? 0,
    calls: calls.length, dir,
  };
}

const queue = [];
for (let run = 1; run <= Number(o.runs); run++) for (const task of tasks) for (const arm of run % 2 ? ['with', 'without'] : ['without', 'with']) {
  if ((o.task ? o.task === task.id : o.set === task.set) && !done.has(`${task.id} ${arm} ${run}`)) queue.push([task, arm, run]);
}
await Promise.all(Array.from({ length: Number(o.jobs) }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const row = summarize(...next, await session(...next));
    if (row.ended === 'killed' && !row.turns) console.log('session did not finish:', next[0].id, next[1], next[2]);
    appendFileSync(out, `${JSON.stringify(row)}\n`);
    console.log(`${row.task} ${row.arm} ${row.run}: ${row.passed ? 'pass' : 'FAIL'} ${row.tokens} tokens $${row.cost?.toFixed(2)} ${row.seconds}s ${row.turns} turns, wakemap ${row.used}x`);
  }
}));
