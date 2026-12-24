# Changelog

Each release lists the features it ships by F-number. Versions follow [Semantic Versioning](https://semver.org).

## Unreleased

- F08: an evaluation with real Claude Code sessions, with and without the skill. On small changes it found no gain in success and no token saving.

## 0.3.0 - 2026-12-24

- F04: tests that name the target without importing it now join the main list, with a reason (ADR-0007).
- F04: helpers from one file share a line instead of taking one each.
- F07: the benchmark can start from a changed function, and reports what reaches the main list.

## 0.2.0 - 2026-12-24

- F06: one setup command, `npx github:jesslyn-ctrl/wakemap install`. The program now travels inside the skill, so a global install is optional (ADR-0006).
- F01, F04: Windows support, tested on every push. Files with Windows line endings are read correctly.
- F02, F04: files can be named with backslashes or by their full path.
- On Windows, git is only run from the PATH, never from the folder being read.

If you installed 0.1.0, run the setup command again to update.

## 0.1.0 - 2026-12-23

First release.

- F01: index for TypeScript, JavaScript, Go, Python and Java that updates itself.
- F02: `wakemap find` and `wakemap why`.
- F03: files that change together, from git history.
- F04: `wakemap brief`, a ranked reading list within a token budget.
- F05: session memory, so code is not shown twice.
- F06: one skill for Claude Code, Codex and Gemini CLI, an installer, and a Claude Code plugin. Gemini CLI is not yet tested in a real session.
- F07: a repeatable benchmark on eight open-source projects.
