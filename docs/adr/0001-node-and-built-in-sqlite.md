# ADR-0001: Node with built-in SQLite

Status: accepted, 2026-12-23

**Context.** The tool must install easily next to several AI CLIs. Python would need an environment manager, and Go or Rust would need a binary per platform.

**Decision.** Plain JavaScript on Node 22.13 or later, using the built-in `node:sqlite` module and its FTS5 search.

**Consequences.** No native build and no compile step. Users on older Node versions must upgrade, so the CLI checks the version first and says so clearly.
