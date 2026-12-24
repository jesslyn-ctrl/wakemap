# F06: Skill and installer

Status: done in v0.1.0, extended in v0.2.0

## Behavior

**Skill.** One `SKILL.md` under 60 lines, used unchanged by every tool. It says to run `brief` before editing unfamiliar code, to use plain search for exact text or tiny repositories, how to pick a session id, and to treat reasons as hints to verify.

**`wakemap install`** detects Claude Code, Codex and Gemini CLI, then writes:

- `~/.claude/skills/wakemap/SKILL.md` for Claude Code
- `~/.agents/skills/wakemap/SKILL.md` for Codex and Gemini CLI

Beside each it puts `app/`, a copy of the program, and the skill's commands call that copy by its full path. It is meant to be run once through `npx`; a global install is optional (ADR-0006).

It lists every folder first and asks before writing. `--yes` skips the question and `--dry-run` only prints the list. `--agents-md` prints a snippet for any other agent and writes nothing. The snippet says `wakemap` when that command is installed, and otherwise gives the full path of an installed copy.

**`wakemap uninstall`** removes those files, with `--cache` to delete the index folder too.

**Claude Code plugin.** The repository includes a plugin manifest and a `bin/` launcher, which Claude Code puts on the Bash path while the plugin is enabled.

## Edge cases

- Without a terminal and without `--yes`, it prints the list, writes nothing and exits with code 2.
- An existing file that Wakemap did not write, or that the user edited, is left alone and reported.
- If none of the three tools is found, it says so and exits with code 1.
- `npx` puts a folder on the PATH for its own run only, so that does not count as `wakemap` being installed.
- A copy with files missing is repaired by the next install. A copy with edited files is left alone, and files added to it are kept.
- The copy inside a skill cannot install itself; it points to the `npx` command.
- `--cache` deletes only Wakemap's own index files, even if the folder holds other things.
- Codex finds the skill but, for an ordinary request, tends to run its own searches. The installer says so and suggests `$wakemap` or the `AGENTS.md` snippet.
- Running install twice changes nothing the second time.

## Acceptance checks

1. All installer tests run in a temporary home folder.
2. Install then uninstall leaves that folder as it started.
3. User-edited files survive both commands.
4. Claude Code and Codex each discover the skill and complete one `brief` in a real session. *Result, 2026-12-23:* Claude Code did so unprompted. Codex did so when the skill was named, and unprompted with the `AGENTS.md` snippet, but not with the skill alone (three tries).
5. The installed skill's own command runs with no `wakemap` on the PATH, on Linux and Windows.
6. The README marks Gemini CLI as untested until check 4 passes for it.
