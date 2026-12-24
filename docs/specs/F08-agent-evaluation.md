# F08: Agent evaluation

Status: done, not part of the installed program

## Question

When an agent makes a real code change, does having Wakemap installed change how often it succeeds, how many tokens it uses, or how long it takes?

F07 measures what Wakemap finds. This measures whether finding it helps.

## Method

- Six tasks are real past commits from chi, gin, hono, flask and httpx. Each changed two or more source files and has tests. The agent gets a short request that does not name any file.
- The agent works in a copy of the project as it was before the commit. The real change is not in the copy's git history, and the folder that holds it is blocked.
- After the session, the project's own tests from the real commit are added and run. The task passes only if they pass.
- Two more tasks need no code map: a question about one file, and a one-word README edit. Here the skill should stay quiet.
- Each task runs three times with the skill and three times without: 48 sessions. The order alternates.
- Every session starts without the user's settings, plugins, memory or other skills. The skill's index starts empty, so building it counts.
- Tasks and prompts were fixed before the counted sessions started, and the report was written before any counted result was read. Pilot sessions are not counted. One hidden test was corrected afterwards; BENCHMARK.md explains it.

## Why not `claude plugin eval`

It cannot grade by running a project's tests, only by matching text or asking another model. A test result is harder to argue with.

## Limits to state in the results

- Three runs per task can show a big difference, not a small one.
- One agent and one model. Codex and Gemini may behave differently.
- The projects are well known, so the model may remember parts of them.
- Commands run in a sandbox without a person to approve anything, so some are refused. This affects both sides.

## Acceptance checks

1. A check proves that each task's tests fail before the real change and pass after it.
2. Each session records whether the skill was available, and the report lists any with the wrong setup.
3. The report says how often chance alone would give a difference as large as the one measured.
4. `docs/BENCHMARK.md` gives the result, including if Wakemap did not help.
