---
name: wakemap
description: Get a short, ranked reading list before changing code - the target's source, its callers, its tests, and files that usually change with it. Use before editing code you have not read yet, when asked what a change would affect, where something lives, or how two parts of a codebase connect. Works on TypeScript, JavaScript, Go, Python and Java.
---

# Wakemap

`wakemap` answers "I am about to change X: what must I read, and what else will move?" in about 1,200 tokens. It runs locally and keeps its own index up to date, so there is nothing to build first.

## Commands

    wakemap brief <file | symbol | question> --session <id>
    wakemap find <text>
    wakemap why <A> <B>

- **brief**: run this before editing code you have not read, instead of opening files one by one.
- **find**: locate a symbol when you only know part of its name.
- **why**: see the chain that connects two symbols or files.

Name one symbol among several with `Parent.name` or `path:name`. Add `--budget 2500` when a brief leaves out items you need.

## Session id

Pick a short random id once per conversation, such as `k7f2`, and pass it to every brief. Code you have already been shown then comes back as one line, not in full.

- If a brief says "shown earlier" but you can no longer see that code, run it again with `--fresh`.
- A subagent has its own context, so it must pick its own id.

## Reading the result

- Every line gives a location and the reason it is listed. Open only the line ranges you need.
- `calls`, `called by`, `extends` and `tests` come from the code itself.
- `likely` marks a guess based on names. Check it before relying on it.
- `changed together in 8 of 10 commits` is a habit seen in git, not a dependency. Consider whether that file needs a matching change.
- A brief can miss links made through reflection, configuration or generated code. Before renaming or deleting something, also run a plain text search for its name.

## When to skip it

- Searching for exact text, such as an error message: use plain search.
- A handful of small files, or code you have already read.
- Exit code 1 means nothing matched, and 2 means the name was unclear. The message lists alternatives.
