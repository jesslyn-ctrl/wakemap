# Wakemap

**What to read, and what else will move, before you change code.**

Wakemap is a small command-line tool and agent skill for Claude Code, Codex, Gemini CLI and anything else with a shell. You name what you are about to change. It answers with a short reading list: the code itself, who calls it, which tests cover it, and which files usually change with it. Every line has a location and a reason.

    $ wakemap brief Context.JSON

    target  context.go:1272-1274  func (c *Context) JSON(code int, obj any)
    func (c *Context) JSON(code int, obj any) {
    	c.Render(code, render.JSON{Data: obj})
    }

    read next
    context.go:239-242  func (c *Context) AbortWithStatusJSON(code int, jsonObj any)  calls Context.JSON
    logger.go:212-220  func ErrorLoggerT(typ ErrorType) HandlerFunc  calls Context.JSON
    middleware_test.go:1-261  file  tests Context.JSON in TestMiddlewareWrite:229
    context_test.go:1-4177  file  changed together in 115 of 166 commits
    ...

    also mentioned in: docs/doc.md, CHANGELOG.md, errors.go, README.md, doc.go

(From [gin](https://github.com/gin-gonic/gin), shortened.)

## Why it is different

- **It starts from the change.** One command gives one ranked answer, not a graph to explore.
- **It combines three signals:** links in the code, git history, and tests. History catches pairs that no import shows, such as a model and its migration.
- **It respects a token budget.** The default is 1,200 tokens, using an estimate. What does not fit is reduced to a path, never cut mid-way.
- **It does not repeat itself.** Within a session, code that was already shown and has not changed comes back as one line.
- **It needs no upkeep.** No build step, server, API key or npm dependencies, and nothing is added to your repository. Your code stays on your machine.

It reads TypeScript, JavaScript, Go, Python and Java.

## Install

You need [Node](https://nodejs.org) 22.13 or later, and git. macOS and Linux are tested; Windows is not.

    npm install -g github:jesslyn-ctrl/wakemap
    wakemap install

`wakemap install` finds your AI tools, lists the files it wants to write, and asks first. Then start a new session in the tool.

- **Claude Code**: uses the skill by itself. Tested in a real session.
- **Codex**: tested in real sessions. With only the skill installed it kept to its own searches, so start a request with `$wakemap`, or add the output of `wakemap install --agents-md` to your `AGENTS.md`.
- **Gemini CLI**: installed to the folder its documentation gives, but not yet tested in a real session.
- **Any other agent**: `wakemap install --agents-md` prints a snippet for your `AGENTS.md`.

Claude Code users can install it as a plugin instead, with no global command:

    /plugin marketplace add jesslyn-ctrl/wakemap
    /plugin install wakemap@wakemap

To remove it: `wakemap uninstall --cache`, then `npm uninstall -g wakemap`.

## Use

    wakemap brief src/orders/service.ts        a file
    wakemap brief OrderService.create          a symbol
    wakemap brief "where are refunds handled"  a question

    wakemap find refund                        locate a symbol
    wakemap why postOrder OrderStore           how two things connect

Run `wakemap --help` for all options.

## Does it work?

We took 320 real commits from eight open-source projects, gave each method one changed file, and counted how many of the commit's other files it found.

| Method | Files found | Tokens |
|---|---:|---:|
| `wakemap brief`, default budget | **66.3%** | 821 |
| `wakemap brief` without git history | 59.2% | 815 |
| Search for the names, list matching files | 64.3% | 300 |
| Search for the names, read matching files | 64.3% | 93,495 |

- Wakemap finds slightly more than opening every search match, for under 1% of the tokens.
- **A plain list of matching file names is a strong rival.** It finds nearly as much for under 40% of the tokens, and beats Wakemap on two of the eight projects. What you get for the difference is the code itself, line ranges, test names and reasons.
- This measures finding files. It does not show that agents finish tasks better or cheaper.

The method, limits and results per project are in [docs/BENCHMARK.md](docs/BENCHMARK.md).

## Limits

- There is no type checker. Links that rest on a name alone are marked `likely`, and unclear ones are counted but not shown. Reflection, dependency injection by string and generated code are invisible.
- History needs history. A new repository gets briefs without it.
- Before renaming or deleting something, also run a plain text search.

## How it is built

Start with the [PRD](docs/PRD.md) and [architecture](docs/ARCHITECTURE.md). Each feature has a [spec](docs/specs), each major decision an [ADR](docs/adr), and each release a [changelog](CHANGELOG.md) entry. Run the tests with `npm test`; there is nothing to install first.

## Credits

The idea of giving agents a queryable map instead of raw files owes a debt to [graphify](https://github.com/Graphify-Labs/graphify), which covers far more: documents, media, dozens of languages and visual graphs. If you want to explore a whole codebase, look there. Wakemap shares no code with it. Parsing is done by [tree-sitter](https://tree-sitter.github.io).

[MIT](LICENSE)
