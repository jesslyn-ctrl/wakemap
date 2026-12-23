# ADR-0004: A CLI and a skill, not an MCP server

Status: accepted, 2026-12-23

**Context.** MCP servers need setup per tool, and their tool definitions can take up context even when unused. Claude Code, Codex and Gemini CLI can all run shell commands and read `SKILL.md` files.

**Decision.** Ship one CLI and one skill. Codex and Gemini CLI both document `~/.agents/skills`, so two locations cover all three tools: that folder and `~/.claude/skills`.

**Consequences.** Anything with a shell can use Wakemap. Chat apps without a shell cannot. An MCP wrapper can be added later without changing the core.
