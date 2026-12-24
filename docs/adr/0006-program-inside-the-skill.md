# ADR-0006: The program travels inside the skill

Status: accepted, 2026-12-24

**Context.** The skill used to need a separate global install, and did nothing without it. Running every command through `npx` would avoid that, but on one Mac it took about 2.2 seconds per command against 0.03 for an installed copy, and it contacts GitHub each time.

**Decision.** `npx` is for setup only. `install` copies the program, about 5 MB, into an `app` folder beside each `SKILL.md`, and writes that copy's full path into the skill's commands. A list of checksums records what was copied, so uninstall and update touch only files that Wakemap wrote.

**Consequences.** One setup command, the same on Windows, macOS and Linux, with nothing on the PATH except Node and git. Updating means running that command again. With both Claude Code and Codex there are two copies. A global install still works, and is what a shared `AGENTS.md` needs, because a full path belongs to one computer.
