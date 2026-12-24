# PRD: Wakemap

Status: v0.1.0, 2026-12-23

## Problem

AI coding agents learn a codebase by searching and reading whole files. That costs tokens, repeats in every session, and still misses files with no visible link to the one being changed, such as a migration that always moves with a model.

## Product

Wakemap is a local command-line tool plus an agent skill. Before an edit, the agent runs `wakemap brief <target>` and gets a short, ranked reading list: what the target is, what depends on it, what usually changes with it, and which tests cover it. Every line gives a reason and an exact line range.

## Users

- **AI agents** (Claude Code, Codex, Gemini CLI, or anything with a shell). They are the main reader of the output.
- **Developers** who install it once and use it across all their repositories.

## Goals

- **G1. Fewer tokens:** find the relevant files with less text than search-and-read.
- **G2. Better recall:** surface related files that code links alone miss.
- **G3. One tool, any agent:** the same command and the same skill text everywhere.
- **G4. No upkeep:** nothing to rebuild, no server, no API key, no files added to the user's repository.

## Success measures for v0.1.0

These were set before any measuring. See [BENCHMARK.md](BENCHMARK.md) for the outcome of M1 and M2.

- **M1:** recall at least equal to the search baseline, using at most half its tokens.
- **M2:** with history on, recall is higher than with history off on repositories with 200 or more usable commits.
- **M3:** first index under 10 seconds for 1,000 source files; a query with nothing changed under 500 ms.
- **M4:** the same `SKILL.md` works in Claude Code and Codex. Gemini CLI is labelled untested until someone runs it.

## Features

- F01 Index
- F02 Find and why
- F03 Git history
- F04 Brief and token budget
- F05 Session memory
- F06 Skill and installer
- F07 Benchmark
- F08 Agent evaluation

## Out of scope for v1

HTML graph views, PDFs and other documents, embeddings, an MCP server, community detection, hooks that block an agent's tools, npm publishing, and languages beyond TypeScript, JavaScript, Go, Python and Java.

## Known risks

- **Code links are approximate.** There is no type checker, so some calls cannot be resolved. Wakemap reports uncertainty and never presents a guess as fact.
- **New repositories have little history.** The tool must be useful without it.
- **Similar tools exist.** cgraphy and repowise use git history, and lean-ctx caches repeat reads. Wakemap competes on being one small command built around the moment before an edit.
- **Agents may ignore the skill.** F07 measures retrieval quality, not whether agents choose to use the tool.
