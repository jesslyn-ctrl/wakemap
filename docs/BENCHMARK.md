# Benchmark

Results for v0.3.0, measured on 2026-12-24. The method is specified in [F07](specs/F07-benchmark.md).

## Question

Given one file from a real past commit, how many of the commit's other files does each method find, and at what token cost?

## Verdict on the targets

- **M1, met as written.** Wakemap found 66.4% of the files with 824 tokens. Searching for the file's exported names and reading every match found 64.3% with 93,495 tokens.
- **M1 needs a caveat.** Listing only the *names* of matching files found 63.5% within the same budget, with 263 tokens. Starting from a whole file, Wakemap's lead in files found is small. Starting from a single function it is larger: 54.4% against 42.6%, with 508 tokens against 120. It spends the extra tokens on source code, line ranges, test names and reasons, whose value this benchmark does not measure.
- **M2, met.** Git history raised the average from 59.4% to 66.4%, and helped in all eight projects. The gain ranges from under 1 point (gson) to 18 points (flask).

## Results

"Files found" is the average share of a commit's other changed files that appear anywhere in the output. "In main list" counts only files listed with a reason, and "Tests in main list" does the same for changed test files. A budget of "none" means unlimited.

### Starting from a file

Split: report, by: file, seed: wakemap, 320 commits

| Method | Budget | Files found | In main list | Tests in main list | Tokens used |
|---|---:|---:|---:|---:|---:|
| wakemap | 600 | 59.5% | 38.5% | 39.6% | 481 |
| wakemap, no history | 600 | 52.6% | 26.1% | 34.7% | 478 |
| search, names only | 600 | 61.2% |  |  | 196 |
| search and read | 600 | 1.5% |  |  | 209 |
| wakemap | 1200 | 66.4% | 46.4% | 53.9% | 824 |
| wakemap, no history | 1200 | 59.4% | 35.9% | 49.7% | 818 |
| search, names only | 1200 | 63.5% |  |  | 263 |
| search and read | 1200 | 3.3% |  |  | 344 |
| wakemap | 2500 | 72.1% | 55.6% | 69.0% | 1428 |
| wakemap, no history | 2500 | 66.6% | 45.3% | 65.8% | 1421 |
| search, names only | 2500 | 64.3% |  |  | 284 |
| search and read | 2500 | 7.3% |  |  | 690 |
| search, names only | none | 64.3% |  |  | 300 |
| search and read | none | 64.3% |  |  | 93495 |

Files found per repository, at 1,200 tokens:

| Repository | Language | Commits | wakemap | no history | names only | search and read |
|---|---|---:|---:|---:|---:|---:|
| hono | TypeScript | 40 | 81.8% | 79.7% | 75.1% | 12.9% |
| express | JavaScript | 40 | 48.3% | 33.3% | 79.6% | 0.0% |
| gin | Go | 40 | 74.9% | 72.4% | 66.8% | 3.5% |
| chi | Go | 40 | 74.8% | 72.0% | 57.9% | 6.8% |
| flask | Python | 40 | 66.1% | 48.1% | 52.3% | 0.0% |
| httpx | Python | 40 | 75.4% | 62.0% | 56.8% | 0.0% |
| requests | Python | 40 | 72.9% | 71.7% | 71.0% | 0.0% |
| gson | Java | 40 | 36.7% | 35.9% | 48.8% | 3.1% |

### Starting from a function

Here the target is the smallest named piece of that file that the commit changed. Commits that changed no named piece are left out.

Split: report, by: symbol, seed: wakemap, 258 commits

| Method | Budget | Files found | In main list | Tests in main list | Tokens used |
|---|---:|---:|---:|---:|---:|
| wakemap | 600 | 52.5% | 43.3% | 48.2% | 352 |
| wakemap, no history | 600 | 40.8% | 27.6% | 36.3% | 344 |
| search, names only | 600 | 41.6% |  |  | 95 |
| search and read | 600 | 1.8% |  |  | 110 |
| wakemap | 1200 | 54.4% | 46.4% | 52.3% | 508 |
| wakemap, no history | 1200 | 42.3% | 31.7% | 40.0% | 498 |
| search, names only | 1200 | 42.6% |  |  | 120 |
| search and read | 1200 | 3.3% |  |  | 180 |
| wakemap | 2500 | 55.2% | 47.9% | 55.2% | 686 |
| wakemap, no history | 2500 | 43.3% | 33.2% | 42.9% | 675 |
| search, names only | 2500 | 43.2% |  |  | 138 |
| search and read | 2500 | 6.8% |  |  | 498 |
| search, names only | none | 43.2% |  |  | 150 |
| search and read | none | 43.2% |  |  | 43487 |

Files found per repository, at 1,200 tokens:

| Repository | Language | Commits | wakemap | no history | names only | search and read |
|---|---|---:|---:|---:|---:|---:|
| hono | TypeScript | 36 | 67.5% | 52.0% | 50.6% | 10.2% |
| express | JavaScript | 31 | 62.6% | 55.1% | 59.4% | 5.6% |
| gin | Go | 30 | 47.7% | 39.4% | 41.4% | 3.3% |
| chi | Go | 33 | 65.0% | 36.0% | 42.8% | 4.6% |
| flask | Python | 29 | 56.5% | 40.4% | 44.9% | 0.0% |
| httpx | Python | 38 | 50.6% | 35.5% | 33.1% | 0.0% |
| requests | Python | 27 | 42.6% | 42.0% | 32.1% | 0.0% |
| gson | Java | 34 | 40.4% | 38.8% | 36.9% | 1.3% |

### What v0.3.0 changed

At 1,200 tokens, on the same commits:

| Start | Version | Files found | In main list | Tests in main list | Tokens used |
|---|---|---:|---:|---:|---:|
| file | 0.2.0 | 66.3% | 45.4% | 50.7% | 821 |
| file | 0.3.0 | 66.4% | 46.4% | 53.9% | 824 |
| function | 0.2.0 | 54.4% | 44.8% | 48.5% | 516 |
| function | 0.3.0 | 54.4% | 46.4% | 52.3% | 508 |

## Does it help an agent finish the work?

**Not measurably, on small changes.** This is the first test with a real agent: 48 Claude Code sessions (2.1.358, Sonnet 5.6) with v0.3.0, on 2026-12-24. The method is in [F08](specs/F08-agent-evaluation.md).

- **Success: no difference.** Every session passed, with and without the skill. The tasks were too easy to show one.
- **Tokens and cost: no saving, and probably a small extra cost.** On the average code change, sessions with the skill used 19% more tokens and cost 12% more. Shuffling the results at random gives a token gap that large 12% of the time and a cost gap that large 4% of the time, so the direction is likely but the size is uncertain.
- **Time: no clear difference.**
- **The skill starts when it should.** It was used in 17 of 18 code changes and in none of the 6 small tasks that did not need it.

| Task | Passed without / with | Tokens without → with | Cost without → with | Seconds without → with | Skill used |
| --- | --- | --- | --- | --- | --- |
| chi-color | 3 of 3 / 3 of 3 | 121k → 166k (+36%) | $0.10 → $0.13 (+29%) | 55 → 52 | 3 of 3 |
| chi-allow | 3 of 3 / 3 of 3 | 226k → 437k (+94%) | $0.23 → $0.31 (+40%) | 96 → 97 | 3 of 3 |
| gin-html | 3 of 3 / 3 of 3 | 209k → 266k (+27%) | $0.16 → $0.18 (+13%) | 39 → 44 | 3 of 3 |
| hono-proto | 3 of 3 / 3 of 3 | 454k → 364k (−20%) | $0.32 → $0.29 (−10%) | 76 → 72 | 3 of 3 |
| flask-cookie | 3 of 3 / 3 of 3 | 204k → 238k (+16%) | $0.18 → $0.20 (+10%) | 40 → 40 | 3 of 3 |
| httpx-text | 3 of 3 / 3 of 3 | 145k → 127k (−12%) | $0.11 → $0.10 (−2%) | 36 → 26 | 2 of 3 |
| quiet-question | 3 of 3 / 3 of 3 | 31k → 32k (+1%) | $0.03 → $0.03 (+2%) | 3 → 4 | 0 of 3 |
| quiet-typo | 3 of 3 / 3 of 3 | 64k → 64k (−0%) | $0.04 → $0.04 (+1%) | 6 → 6 | 0 of 3 |
| **All code changes** | 18 of 18 / 18 of 18 | 226k → 266k (+18%) | $0.18 → $0.20 (+11%) | 57 → 55 | 17 of 18 |
| **Both quiet tasks** | 6 of 6 / 6 of 6 | 48k → 48k (+0%) | $0.04 → $0.04 (+1%) | 5 → 5 | 0 of 6 |

Averages per session. Tokens count everything the model read or wrote in every step, most of it cached, so cost is the fairer measure. The percentages in the text give each task equal weight, so they differ slightly from the table.

**Why there was no saving.** The brief was added to the agent's own reading and did not replace it. After a brief, agents usually still searched and opened whole files. Command output and files read came to about 8,200 tokens per session with the skill and 7,600 without.

**What weakens this result:**

- The sandbox refused some of the agents' scripted edits, 31 times without the skill and 30 with it. Agents then often made many small edits, which costs far more tokens. This hit both sides but adds a lot of noise.
- The hono task was first graded as failed in all six sessions, three on each side. The request asked for the route to be rejected when it is added, but one hidden test expected a later rejection. That test file was removed and the saved work graded again. It does not change the comparison.
- Six small changes in well-known projects say little about large or private codebases, where finding the right files is harder.

## Where Wakemap does worse

- **express (48.3% against 79.6%).** Its code attaches functions to shared objects named `res`, `req` and `app`, and tests reach them through those variables. Wakemap cannot trace such calls, while a text search for `app` matches nearly every test.
- **gson (36.7% against 48.8%).** Long Java paths use up the budget quickly, and history adds little.
- **Small budgets.** At 600 tokens, a list of names finds slightly more.

## Limits

- Apart from the agent sessions, this measures finding files, not finishing tasks.
- Files changed in one commit stand in for "relevant files". That favors methods that use history.
- The searches are simpler than what a skilled agent would do.
- Ranking choices were made on 200 separate commits from the same eight projects. No commit is in both sets, but the projects are the same, so results elsewhere may differ.

## Token estimate

Wakemap estimates tokens as characters divided by 3.5. For 320 briefs, the `o200k_base` tokenizer counted 4% fewer tokens than estimated overall. The worst single brief had 23% more. Claude and Gemini use other tokenizers, so treat the budget as a close estimate, not a guarantee.

## Reproduce

    node bench/run.js

This clones the eight projects, at the commits pinned in `bench/repos.json`, into `.bench/` and takes several minutes. Add `--by symbol` to start from the changed function. The token estimate was checked on v0.1.0.

The agent sessions have [their own guide](../evals/README.md). They use your Claude plan or API credit.
