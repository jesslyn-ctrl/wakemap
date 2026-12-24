# Architecture

Status: matches v0.1.0

## Overview

    agent -> skill -> wakemap CLI -> refresh -> index (SQLite) -> rank -> budget -> text
                                       |
                                source files + git log

Each command is a short-lived process. There is no daemon.

## Components

Each component is one module with one job.

- `cli`: parses arguments, prints output, sets exit codes.
- `scan`: lists source files.
- `refresh`: detects which files changed and re-indexes those.
- `parse`: turns one file into symbols and references using tree-sitter.
- `store`: owns the SQLite schema and is the only module that runs SQL.
- `resolve`: links a reference to the symbol it most likely means.
- `history`: reads `git log` and computes files that change together.
- `query`: finds what the user named, and explains connections.
- `mentions`: finds files that mention a name as plain text, using `git grep`.
- `rank`: combines signals into one ordered list with reasons.
- `brief`: fits the list into the token budget and formats it.
- `session`: tracks what a conversation has already been shown.
- `install`: adds and removes the skill.

The code is plain JavaScript modules with JSDoc types, so there is no build step.

## Data flow

1. Find the repository root. Open its index in `~/.cache/wakemap/<hash of the root path>.db`. `WAKEMAP_CACHE` overrides the folder. If a sandbox blocks it, use the temporary folder, or memory as a last resort.
2. Refresh: compare size and modified time, hash the files that differ, and re-parse only those whose hash changed.
3. If `HEAD` moved, recompute history.
4. Answer the command from the index.

## Index schema

- `meta(key, value)`: schema version and the `HEAD` used for history.
- `files(id, path, lang, size, mtime, hash, lines, is_test, status)`
- `symbols(id, file_id, name, kind, parent, start_line, end_line, signature, exported, is_default, hash)`
- `refs(id, file_id, from_id, name, qualifier, kind, line, source)`: `kind` is `call`, `use` (a function passed as a value), `type`, `inherit`, `import` or `reexport`. `qualifier` is what came before the dot. `source` is the module a name was imported from.
- `symbol_words(word, symbol_id)`: the separate words in each symbol's name, path and signature.
- `file_commits(path, commits)` and `file_pairs(path_a, path_b, together)`
- `shown(session, symbol_key, hash, shown_at)`

A schema version mismatch or a corrupt file rebuilds the index. It is only a cache.

## Resolving references

References are stored by name and resolved when queried, so editing one file never leaves a stale link in another. The first rule that matches wins:

1. a symbol in the same file
2. a symbol in a file that this file imports
3. a symbol in the same package or directory (Go and Java)
4. for `x.name()`, the member `name` of `x`'s declared type, including inherited members
5. for `x.name()` with no known type, a type whose name matches `x`, or else the only member with that name in the repository; marked `likely`

Rule 5 ignores names that built-in types share, such as `map` and `get`. If several candidates remain, the reference is counted as unclear and not shown as a link. A call to an interface method is also a `likely` call to each implementation. There is no type inference: `x := build()` leaves the type of `x` unknown.

## Ranking

Each signal gives an item a weight from 0 to 1:

- target: 1.0
- direct caller, or subclass or implementer: 0.8
- test that references the target: 0.7
- changes together: 0.7 x confidence
- direct callee: 0.6
- test file that names the target only as text: 0.55, at most 3 files
- code that names the target only as a type, or a type the target uses: 0.5
- file that imports the target: 0.4
- caller of a calling function: 0.3

Items with several signals combine them as `1 - product(1 - weight)`, so agreement raises the rank. A `likely` link has its weight halved. Ties sort by path, then line, so output is repeatable. The weights are starting values; F07 may change them, and any change is recorded in an ADR.

## Failure behavior

- A file that fails to parse is skipped and counted in the output.
- Without git, or without enough history, the brief still works and says history is unavailable.
- Two processes at once are safe: SQLite runs in WAL mode with a busy timeout, and each refresh is one transaction.

## Privacy

Wakemap makes no network calls. The cache holds paths, names, signatures and hashes, not full file contents. Source shown in a brief is read from disk at that moment.
