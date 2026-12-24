# Agent evaluation

Does an agent do better work, or cheaper work, with Wakemap installed? This runs real Claude Code sessions on real past changes, with and without the skill, and checks the results with the projects' own tests. The method is in [F08](../docs/specs/F08-agent-evaluation.md) and the results are in [BENCHMARK.md](../docs/BENCHMARK.md).

You need macOS or Linux, Node.js 22.13+, git, Go, Python 3.12 and Claude Code, signed in. **The sessions use your own Claude plan or API credit.**

```sh
export EVAL_HOME=~/.cache/wakemap-eval   # not inside ~/.claude: Claude Code refuses edits there
node evals/setup.mjs                     # download the projects (once)
node evals/check.mjs                     # prove every task is fair
node evals/run.mjs --runs 1 --task flask-cookie --name try
node evals/run.mjs --runs 3 --name main  # all 48 sessions
node evals/report.mjs main
```

An interrupted run continues where it stopped if you use the same `--name`. Everything is kept in `EVAL_HOME`, including each session's transcript. Delete that folder when you are finished.
