# Wakemap

[![CI](https://github.com/jesslyn-ctrl/wakemap/actions/workflows/ci.yml/badge.svg)](https://github.com/jesslyn-ctrl/wakemap/actions/workflows/ci.yml)

Wakemap tells an AI coding agent what to read before it changes something. Give it a file, a function or a question, and it prints the source, the callers, the tests, and the files that usually change along with it.

It is a command-line tool with a skill for Claude Code, Codex and Gemini CLI. Any other agent that can run shell commands can use it too.

## Example

Say you want to change `Context.JSON` in [gin](https://github.com/gin-gonic/gin):

```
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

also mentioned in: docs/doc.md, CHANGELOG.md, errors.go, README.md, doc.go
```

The output is shortened here. Each line under `read next` has a location, a signature and the reason it was picked.

## Install

Requires git and [Node.js](https://nodejs.org) 22.13 or later. Works on macOS and Linux. I haven't tried it on Windows.

```sh
npm install -g github:jesslyn-ctrl/wakemap
wakemap install
```

The second command adds the skill to the AI tools it finds. It shows you the files first and asks before writing them. Restart your AI tool afterwards.

| Tool | Status |
|---|---|
| Claude Code | Works. Picks up the skill by itself. |
| Codex | Works, but tends to ignore the skill. Start your request with `$wakemap`, or see below. |
| Gemini CLI | Should work, not tested yet. |
| Other agents | Add the snippet below to `AGENTS.md`. |

To print a snippet for your project's `AGENTS.md`:

```sh
wakemap install --agents-md
```

<details>
<summary>Install as a Claude Code plugin instead</summary>

```
/plugin marketplace add jesslyn-ctrl/wakemap
/plugin install wakemap@wakemap
```

</details>

## Usage

Your agent runs these for you, but you can use them yourself.

| Command | What it does |
|---|---|
| `wakemap brief src/orders/service.ts` | Reading list for a file |
| `wakemap brief OrderService.create` | Reading list for a function, method or class |
| `wakemap brief "where are refunds handled"` | Reading list for a question |
| `wakemap find refund` | Search for a symbol by name |
| `wakemap why postOrder OrderStore` | Show how two things are connected |

Options for `brief`:

| Option | What it does |
|---|---|
| `--budget 2500` | Allow a longer answer. The default is about 1,200 tokens. |
| `--session abc1` | Skip code already shown under this id, unless it changed |
| `--fresh` | Show that code again |
| `--no-history` | Ignore git history |
| `--json` | Print JSON |

## How it works

1. Wakemap parses your code with [tree-sitter](https://tree-sitter.github.io) and stores functions, classes, calls and imports in a small SQLite file under `~/.cache/wakemap`.
2. It reads the last 1,500 commits to see which files tend to change together. This is how it can connect a model to its SQL migration, even though neither imports the other.
3. When you ask for a brief, it ranks everything related to your target and prints as much as fits in the token budget. Whatever doesn't fit is listed by path.

The index updates itself on every run, and only changed files are parsed again. Everything happens on your machine. There are no API keys, and nothing is written to your repository.

Supported languages: TypeScript, JavaScript, Go, Python and Java.

## Benchmark

I took 320 past commits from eight open-source projects, gave each method one of the changed files, and checked how many of the others it found.

| Method | Files found | Tokens |
|---|---:|---:|
| `wakemap brief` | 66.3% | 821 |
| `wakemap brief --no-history` | 59.2% | 815 |
| grep, list the matching files | 64.3% | 300 |
| grep, read the matching files | 64.3% | 93,495 |

Listing grep matches is cheaper and finds almost as many files, but gives you only file names. It also did better than Wakemap on two of the projects, express and gson.

The test only covers finding files. I haven't measured whether agents write better code with it. Details are in [docs/BENCHMARK.md](docs/BENCHMARK.md).

## Limitations

- There is no type checker, so some links are guesses. Those are marked `likely`.
- It can't see calls made through reflection, string-based dependency injection or generated code. Do a normal text search before you rename or delete something.
- New repositories don't have enough history for the "changed together" part. The rest still works.

## Uninstall

```sh
wakemap uninstall --cache
npm uninstall -g wakemap
```

## Development

```sh
git clone https://github.com/jesslyn-ctrl/wakemap
cd wakemap
npm test
```

There are no dependencies to install. The design docs are in [docs](docs): start with the [PRD](docs/PRD.md) and the [architecture](docs/ARCHITECTURE.md). Every feature has a [spec](docs/specs), and bigger decisions are written up as [ADRs](docs/adr). Releases are listed in the [changelog](CHANGELOG.md).

## Credits

Inspired by [graphify](https://github.com/Graphify-Labs/graphify), which maps whole codebases, documents and media into a graph. Wakemap is a separate project with its own code and a much smaller scope.

## License

[MIT](LICENSE)
