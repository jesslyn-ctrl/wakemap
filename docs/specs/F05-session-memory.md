# F05: Session memory

Status: done in v0.1.0

## Behavior

- `--session <id>` on `brief` turns it on. Without it, nothing is remembered.
- When a target's source has already been shown in that session and has not changed, the brief prints one line instead: `shown earlier, unchanged: path:start-end name (--fresh to show again)`.
- The freed budget goes to other items.
- `--fresh` shows everything again and resets that session's record.
- Changed source is shown again and marked `changed since last shown`.
- Code that was too long to show is not recorded as shown.
- Entries expire after 24 hours.

## Edge cases

- **Compacted conversations:** the agent may no longer have the earlier text, and Wakemap cannot detect that. The skill tells the agent to use `--fresh` when it cannot see the code.
- **Subagents** have separate context, so the skill tells each one to use its own id.
- A symbol that only moved to other lines counts as unchanged, and the new line range is printed.

## Acceptance checks

1. A second identical brief replaces the source with the one-line pointer.
2. Editing the symbol shows it again; editing elsewhere in the file does not.
3. Different session ids do not affect each other.
4. `--fresh` and the 24-hour expiry both show the source again.
