# ADR-0005: List paths for what does not fit

Status: accepted, 2026-12-23. ADR-0007 makes one exception for tests.

**Context.** On 200 tuning commits, the first version of `brief` found 43.8% of the files at 1,200 tokens. Simply listing the files that `git grep` matched found 53.2%, using fewer tokens. Wakemap was missing files for two reasons: it knew about them but had no budget left, or they were docs and changelogs that name the code only as text.

**Decision.** End each brief with up to two lines of bare paths, taking at most 20% of the budget: related items that did not fit, and files that mention the target's name as text. Also treat `test/` and `tests/` folders as tests.

**Consequences.** The same tuning commits then gave 62.3%. A path costs about 10 tokens, so this is the cheapest recall available. Text mentions can be coincidental, so they are labelled separately and never mixed into the ranked list.
