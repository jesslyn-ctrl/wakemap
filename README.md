# Wakemap

[![CI](https://github.com/jesslyn-ctrl/wakemap/actions/workflows/ci.yml/badge.svg)](https://github.com/jesslyn-ctrl/wakemap/actions/workflows/ci.yml)

An agent skill that shows your AI what to read before it changes code.

Coding agents usually start by searching and opening file after file. With Wakemap, the agent runs one command and gets a short list of what matters for the change: the code itself, what calls it, its tests, and the files that usually change with it.

It works with Claude Code, Codex, and other agents that can run shell commands.

## What it looks like

You ask your agent:

> Allow partial refunds in `refundOrder`.

The skill has it run `wakemap brief refundOrder` first, which returns:

```
target  src/orders.ts:3-6  async function refundOrder(id: string, amount: number)
export async function refundOrder(id: string, amount: number) {
  if (amount <= 0) throw new Error('Refund must be positive');
  return sendRefund(id, amount);
}

read next
src/api.ts:3-6  async function postRefund(req: Request)  calls refundOrder
src/support.ts:3-5  function refundInFull(order: { id: string; total: number })  calls refundOrder
db/orders.sql:1-2  file  changed together in 4 of 4 commits
tests/orders.test.ts:1-5  file  tests refundOrder in line 4
src/payments.ts:1-3  async function sendRefund(orderId: string, amount: number)  called by refundOrder

also mentioned in: docs/refunds.md

other lines with refundOrder
src/api.ts:1: import { refundOrder } from './orders';
src/api.ts:5: return Response.json(await refundOrder(id, amount));
src/support.ts:1: import { refundOrder } from './orders';
src/support.ts:4: return refundOrder(order.id, order.total);
tests/orders.test.ts:1: import { refundOrder } from '../src/orders';
tests/orders.test.ts:4: await expect(refundOrder('o1', 0)).rejects.toThrow();
docs/refunds.md:3: `refundOrder` sends the money back to the original card.

code of the items above
src/api.ts:3-6
export async function postRefund(req: Request) {
  const { id, amount } = await req.json();
  return Response.json(await refundOrder(id, amount));
}
src/support.ts:3-5
export function refundInFull(order: { id: string; total: number }) {
  return refundOrder(order.id, order.total);
}
src/payments.ts:1-3
export async function sendRefund(orderId: string, amount: number) {
  return fetch('https://payments.example/refunds', { method: 'POST', body: JSON.stringify({ orderId, amount }) });
}

~499 of 2500 tokens | history: ok
```

Nothing in the code links `refundOrder` to `db/orders.sql`. Wakemap lists it because git history shows the two files change together.

## Install

You need git and [Node.js](https://nodejs.org) 22.13 or later, on Windows, macOS or Linux.

```sh
npx github:jesslyn-ctrl/wakemap install
```

This adds the skill and its program (about 5 MB) to the AI tools it finds, and asks before writing anything. Start a new session afterwards. To update, run it again.

| Agent | How to use it |
|---|---|
| Claude Code | Just ask. It picks up the skill by itself. |
| Codex | Start your request with `$wakemap`. |
| Gemini CLI | The skill is installed, but I haven't tested it there yet. |
| Others | Install the command below, run `wakemap install --agents-md`, and paste the output into your `AGENTS.md`. |

The `AGENTS.md` snippet also gets Codex to use Wakemap without being told.

To have the `wakemap` command for yourself, or for a shared `AGENTS.md`, run `npm install -g github:jesslyn-ctrl/wakemap`.

## What the skill can do

| The agent wants to | It runs |
|---|---|
| Prepare a change to a file or function | `wakemap brief refundOrder` |
| Find where something is handled | `wakemap brief "where are refunds handled"` |
| Look up a name | `wakemap find refund` |
| See how two things connect | `wakemap why postRefund sendRefund` |

Answers stay within about 2,500 tokens by default. Within a conversation, code the agent has already seen is not sent again unless it changed.

With the command installed you can run these yourself. `wakemap --help` lists the options.

## Good to know

- It reads TypeScript, JavaScript, Go, Python and Java.
- It runs on your machine, needs no API key, and adds no files to your project. The index updates itself.
- Links it is unsure about are marked `likely`. It can miss calls made through reflection or generated code, so do a text search before renaming or deleting something.
- In a test on 320 past commits, it found 66% of the related files using about 820 tokens. Opening every grep match found 64% and took about 93,000. Listing only the names of grep matches also found 64%, for about 300. Starting from one function instead of a whole file, Wakemap found 54% and the grep list 43%. [Full results](docs/BENCHMARK.md)
- In 48 real Claude Code sessions on small changes to well-known projects, it did not save tokens or improve the results: every session succeeded with or without it. Larger codebases have not been tested yet. [Details](docs/BENCHMARK.md#does-it-help-an-agent-finish-the-work)

## Uninstall

```sh
npx github:jesslyn-ctrl/wakemap uninstall --cache
```

If you also installed the command, run `npm uninstall -g wakemap`.

## More

[Architecture](docs/ARCHITECTURE.md) · [Feature specs](docs/specs) · [Decisions](docs/adr) · [Changelog](CHANGELOG.md)

To work on Wakemap, clone the repo and run `npm test`. There is nothing else to install.

Inspired by [graphify](https://github.com/Graphify-Labs/graphify), but a separate project with its own code. [MIT licensed](LICENSE).
