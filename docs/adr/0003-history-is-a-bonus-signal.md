# ADR-0003: Git history is a bonus signal

Status: accepted, 2026-12-23

**Context.** We measured six local repositories. Four, with 67 to 314 usable commits, had 33 to 59 strong file pairs each. Two, with 1 and 19 usable commits, had none.

**Decision.** History adds to the ranking but is never required, and the output always says when it is unavailable.

**Consequences.** New repositories still get useful briefs. Co-change is a correlation, so its reason reads "changed together in 8 of 10 commits" and never "depends on".
