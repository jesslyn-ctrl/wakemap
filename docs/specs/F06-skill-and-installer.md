# F06: Skill and installer

Status: draft

## Behavior

**Skill.** One `SKILL.md` under 60 lines, used unchanged by every tool. It says to run `brief` before editing unfamiliar code, to use plain search for exact text or tiny repositories, how to pick a session id, and to treat reasons as hints to verify.

**`wakemap install`** detects Claude Code, Codex and Gemini CLI, then writes:

- `~/.claude/skills/wakemap/SKILL.md` for Claude Code
- `~/.agents/skills/wakemap/SKILL.md` for Codex and Gemini CLI

It lists every file first and asks before writing. `--yes` skips the question and `--dry-run` only prints the list. `--agents-md` prints a snippet for any other agent and writes nothing.

**`wakemap uninstall`** removes those files, with `--cache` to delete the index folder too.

**Claude Code plugin.** The repository includes a plugin manifest and a `bin/` launcher, which Claude Code puts on the Bash path while the plugin is enabled.

## Edge cases

- Without a terminal and without `--yes`, it prints the list, writes nothing and exits with code 2.
- An existing file that Wakemap did not write, or that the user edited, is left alone and reported.
- Running install twice changes nothing the second time.

## Acceptance checks

1. All installer tests run in a temporary home folder.
2. Install then uninstall leaves that folder as it started.
3. User-edited files survive both commands.
4. Claude Code and Codex each discover the skill and complete one `brief` in a real session.
5. The README marks Gemini CLI as untested until check 4 passes for it.
