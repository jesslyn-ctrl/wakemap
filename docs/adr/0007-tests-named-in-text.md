# ADR-0007: Rank tests that only name the target, and group helpers

Status: accepted, 2026-12-24

**Context.** A brief on Wakemap's own `install` function put its test file under "also mentioned in", without a reason, because those tests run the command line and never import the function. The same brief spent 13 lines on small helpers from the same file.

**Decision.** Up to 3 test files that name the target as text join the ranked list with a weight of 0.55, just below a direct callee, since text is weaker evidence than a code link. Three or more items from one file that are listed only because the target calls them share one line. This is an exception to ADR-0005; other text mentions stay as bare paths.

**Consequences.** On 258 reporting commits, starting from the changed function at 1,200 tokens, the relevant tests reached the main list 52.3% of the time, up from 48.5%. The files found stayed at 54.4%, and the average brief went from 516 to 508 tokens. A common name such as `get` can bring in an unrelated test, which is why the reason says "mentions" and not "tests". Listing 5 tests instead of 3 did not help on the tuning commits.
