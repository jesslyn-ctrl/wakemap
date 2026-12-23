# ADR-0001: Node with built-in SQLite

Status: accepted, 2026-12-23

**Context.** The tool must install easily next to several AI CLIs. Python would need an environment manager, and Go or Rust would need a binary per platform.

**Decision.** Plain JavaScript on Node 22.13 or later, using the built-in `node:sqlite` module. Word search uses an ordinary table, because the SQLite inside Node 22.13 is built without FTS5.

**Consequences.** No native build and no compile step. Users on older Node versions must upgrade, so the CLI checks the version first and says so clearly.
