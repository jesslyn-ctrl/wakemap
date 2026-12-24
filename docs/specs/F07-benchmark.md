# F07: Benchmark

Status: done in v0.1.0

## Question

Given one file from a real past commit, how many of the other files in that commit does each method find, and at what token cost?

## Method

- Use at least one public repository per language, pinned to a commit. No private repository is used.
- Sample commits that change 2 to 10 counted files (as F03 defines them), with a fixed random seed. Pick one source file as the target.
- Check out the parent commit, so neither the index nor the history can see the answer.
- Compare Wakemap and Wakemap with `--no-history` against two search baselines. Both run `git grep` for the target's exported names and take the matching files, most matches first:
  - **search and read** reads each file in full. This is the baseline that M1 refers to.
  - **search, names only** just lists file names and match counts. It is the cheapest possible search and so the hardest to beat on tokens, though it shows no code and gives no reasons.
- Run it from the target file (`--by file`) and from the smallest named piece of it that the commit changed (`--by symbol`). A commit that changed no named piece is left out of the second.
- Report the share of files found anywhere in the output, and the share that made the main list, where each has a reason. Count tests separately too.
- Leave out the code and lines that fill the rest of a brief's budget (ADR-0008), since they do not change which files are found.
- Report recall, tokens used and sample size per repository, not only an overall average.
- Tune weights on one set of commits and report results on a separate set.

## Limits to state in the results

- This measures retrieval, not whether an agent finishes tasks better or cheaper.
- Files in one commit are a stand-in for "relevant files", and this favors history-based methods.
- The baseline is simpler than a skilled agent's own searching.

## Acceptance checks

1. One command reproduces the published numbers.
2. A test proves the target commit is not visible during a run.
3. The token estimate is compared with a real tokenizer and the error is reported.
4. `docs/BENCHMARK.md` states whether M1 and M2 were met, including if they were not.
