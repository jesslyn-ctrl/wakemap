# F01: Index

Status: done in v0.1.0

## Behavior

- Runs automatically at the start of `brief`, `find` and `why`. There is no separate build command.
- In a git repository, covers tracked files plus untracked files that are not ignored. Elsewhere, walks the folder and skips hidden folders, `node_modules`, `vendor`, `dist`, `build` and `target`.
- Handles `.ts .tsx .mts .cts .js .jsx .mjs .cjs .go .py .java`.
- Records functions, methods, classes, interfaces, types, enums and top-level constants, with line range and signature. Code nested inside a function belongs to that function.
- Records calls, functions passed as values, imports, inheritance and type references.
- Marks tests by path: `*.test.*`, `*.spec.*`, `__tests__/`, `test/`, `tests/`, `*_test.go`, `test_*.py`, `*_test.py`, `*Test.java`.

## Edge cases

- Skips files over 512 KB, files with a line over 5,000 characters, and symlinks.
- A file with syntax errors keeps the symbols that did parse.
- Deleted and renamed files leave the index on the next query.
- An unreadable or corrupt index is rebuilt.

## Acceptance checks

1. For each language, a fixture yields exactly the expected symbols, line ranges and references.
2. Editing one file re-parses only that file.
3. Deleting a file removes its symbols.
4. Ignored files are never indexed.
5. No file is created or changed inside the target repository.
6. Two processes started together both succeed with the same result.
7. M3 timing holds on a public repository of about 1,000 source files.
