# Benchmark

Results for v0.1.0, measured on 2026-12-23. The method is specified in [F07](specs/F07-benchmark.md).

## Question

Given one file from a real past commit, how many of the commit's other files does each method find, and at what token cost?

## Verdict on the targets

- **M1, met as written.** Wakemap found 66.3% of the files with 821 tokens. Searching for the file's exported names and reading every match found 64.3% with 93,495 tokens.
- **M1 needs a caveat.** Listing only the *names* of matching files found 63.5% within the same budget, with 263 tokens. Wakemap's lead in files found is small. It spends the extra tokens on source code, line ranges, test names and reasons, whose value this benchmark does not measure.
- **M2, met.** Git history raised the average from 59.2% to 66.3%, and helped in all eight projects. The gain ranges from under 1 point (gson) to 19 points (flask).

## Results

"Files found" is the average share of a commit's other changed files that appear in the output. A budget of "none" means unlimited.

Split: report, seed: wakemap, 320 commits

| Method | Budget | Files found | Tokens used |
|---|---:|---:|---:|
| wakemap | 600 | 59.5% | 476 |
| wakemap, no history | 600 | 52.7% | 473 |
| search, names only | 600 | 61.2% | 196 |
| search and read | 600 | 1.5% | 209 |
| wakemap | 1200 | 66.3% | 821 |
| wakemap, no history | 1200 | 59.2% | 815 |
| search, names only | 1200 | 63.5% | 263 |
| search and read | 1200 | 3.3% | 344 |
| wakemap | 2500 | 72.0% | 1425 |
| wakemap, no history | 2500 | 66.5% | 1419 |
| search, names only | 2500 | 64.3% | 284 |
| search and read | 2500 | 7.3% | 690 |
| search, names only | none | 64.3% | 300 |
| search and read | none | 64.3% | 93495 |

Files found per repository, at 1,200 tokens:

| Repository | Language | Commits | wakemap | no history | names only | search and read |
|---|---|---:|---:|---:|---:|---:|
| hono | TypeScript | 40 | 81.8% | 79.7% | 75.1% | 12.9% |
| express | JavaScript | 40 | 47.9% | 32.9% | 79.6% | 0.0% |
| gin | Go | 40 | 74.9% | 72.4% | 66.8% | 3.5% |
| chi | Go | 40 | 74.8% | 72.0% | 57.9% | 6.8% |
| flask | Python | 40 | 66.1% | 47.4% | 52.3% | 0.0% |
| httpx | Python | 40 | 75.4% | 62.0% | 56.8% | 0.0% |
| requests | Python | 40 | 72.9% | 71.7% | 71.0% | 0.0% |
| gson | Java | 40 | 36.7% | 35.9% | 48.8% | 3.1% |

## Where Wakemap does worse

- **express (47.9% against 79.6%).** Its code attaches functions to shared objects named `res`, `req` and `app`, and tests reach them through those variables. Wakemap cannot trace such calls, while a text search for `app` matches nearly every test.
- **gson (36.7% against 48.8%).** Long Java paths use up the budget quickly, and history adds little.
- **Small budgets.** At 600 tokens, a list of names finds slightly more.

## Limits

- This measures finding files. It does not show that agents finish tasks better or cheaper.
- Files changed in one commit stand in for "relevant files". That favors methods that use history.
- The searches are simpler than what a skilled agent would do.
- Ranking choices were made on 200 separate commits from the same eight projects. No commit is in both sets, but the projects are the same, so results elsewhere may differ.

## Token estimate

Wakemap estimates tokens as characters divided by 3.5. For 320 briefs, the `o200k_base` tokenizer counted 4% fewer tokens than estimated overall. The worst single brief had 23% more. Claude and Gemini use other tokenizers, so treat the budget as a close estimate, not a guarantee.

## Reproduce

    node bench/run.js

This clones the eight projects, at the commits pinned in `bench/repos.json`, into `.bench/` and takes several minutes. Two full runs gave identical tables.
