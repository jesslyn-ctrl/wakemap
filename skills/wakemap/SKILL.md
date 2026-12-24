---
name: wakemap
description: Run this first, before grep or opening files, when you plan to change code you have not read, or are asked what a change would affect, which tests cover something, where something lives, or how two parts of a codebase connect. One command returns the source, callers, tests and files that usually change with it, with line ranges. Works on TypeScript, JavaScript, Go, Python and Java.
---

# Wakemap

**Your next command should be a `brief`, not a search:**

    wakemap brief <file | symbol | question> --session <id>

It answers "I am about to change X: what must I read, and what else will move?" in at most 2,500 tokens, and replaces the usual round of searching and opening files. It runs locally and keeps its own index up to date, so there is nothing to build first.

## Commands

- `wakemap brief <target>`: read this before anything else.
- `wakemap find <text>`: locate a symbol when you only know part of its name.
- `wakemap why <A> <B>`: see the chain that connects two symbols or files.

Name one symbol among several with `Parent.name` or `path:name`. Add `--budget 5000` when a brief leaves out code you need.

## After a brief

**Do not open or search for what it already shows.** The code in a brief is the file's current text, complete and unshortened, so you can edit from it.

- If something is missing, open only the line ranges listed under `read next`, not whole files.
- If your edit tool insists on reading a file first, read just the lines you will change.
- Run a second brief only for a symbol the first one did not cover.

## Session id

Pick a short random id once per conversation, such as `k7f2`, and pass it to every brief. Code you have already been shown then comes back as one line, not in full.

- If a brief says "shown earlier" but you can no longer see that code, run it again with `--fresh`.
- A subagent has its own context, so it must pick its own id.

## Reading the result

- Every line under `read next` gives a location and the reason it is listed.
- `code of the items above` is the source of the closest ones. `other lines with X` is what a text search for X would find first.
- `calls`, `called by`, `extends` and `tests` come from the code itself.
- `test that mentions X` found the name as text only. Open it to see whether it really covers X.
- `likely` marks a guess based on names. Check it before relying on it.
- `changed together in 8 of 10 commits` is a habit seen in git, not a dependency. Consider whether that file needs a matching change.
- A brief can miss links made through reflection, configuration or generated code. Before renaming or deleting something, also run a plain text search for its name.

## When to skip it

- Searching for exact text, such as an error message: use plain search.
- A handful of small files, or code you have already read.
- Exit code 1 means nothing matched, and 2 means the name was unclear. The message lists alternatives.
