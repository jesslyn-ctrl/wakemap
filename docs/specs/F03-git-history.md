# F03: Git history

Status: draft

## Behavior

- Reads the latest 1,500 non-merge commits on the current branch.
- Uses commits that touch 2 to 20 indexed files. Larger ones are usually reformatting or bulk moves.
- For files A and B, confidence is `commits with both / usable commits with A`.
- Keeps a pair when they appear together at least 3 times with confidence of at least 0.5.
- Recomputes only when `HEAD` changes.
- `--no-history` turns the signal off.

## Edge cases

- Not a git repository, no commits, or fewer than 3 usable commits: report `history: unavailable` with the reason.
- Shallow clone: use what exists and report `history: partial`.
- Renames are not followed in v1. Paths that no longer exist are dropped.
- File names with spaces or non-ASCII characters are read safely using NUL-separated output.

## Acceptance checks

1. A generated repository yields the expected pairs and confidence in both directions.
2. A 21-file commit has no effect.
3. A new commit triggers one recompute; a repeated query triggers none.
4. Every edge case above has a test.
