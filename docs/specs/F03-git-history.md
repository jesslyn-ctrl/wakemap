# F03: Git history

Status: done in v0.1.0

## Behavior

- Reads the latest 1,500 non-merge commits on the current branch.
- Counts every tracked file, including ones Wakemap does not parse, such as SQL, GraphQL and YAML. Lockfiles, images, fonts and other binary files are left out.
- Uses commits that touch 2 to 20 counted files. Larger ones are usually reformatting or bulk moves.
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
4. A `.sql` file that changes with a `.go` file is paired with it; a lockfile is not.
5. Every edge case above has a test.
