# F02: Find and why

Status: done in v0.1.0

## Behavior

**`wakemap find <text>`** lists matching symbols as `path:start-end kind signature`. Exact names come first, then prefixes, then full-text matches. It shows 10 by default; `--limit N` changes that.

**`wakemap why <A> <B>`** explains how two symbols or files connect. It prints the shortest chain of up to 5 links that all point the same way, one per line with its kind and location. If there is none, it looks for something both touch within 2 links; a shared type comes last. Tests are skipped unless A or B is one. Longer mixed chains are left out on purpose: in a large repository everything shares something, so they explain nothing. If the two files also change together, it says so on a separate line.

Both accept `Parent.name` and `path:name` to pick one symbol among several.

## Edge cases

- An ambiguous name in `why` prints the candidates and exits with code 2.
- No match exits with code 1 and offers up to 3 close names, allowing for one or two typing mistakes.
- No chain is a valid answer: "no link found", exit code 0.
- `likely` links are labelled in the chain.

## Acceptance checks

1. An exact match ranks above prefix and full-text matches.
2. `userService` is found by searching `user service`.
3. `why` returns the shortest chain in a fixture that has two routes.
4. Each exit code above is covered by a test.
