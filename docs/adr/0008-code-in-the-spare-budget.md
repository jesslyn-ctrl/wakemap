# ADR-0008: Spend the spare budget on code

Status: accepted, 2026-12-24

**Context.** In the first agent sessions (F08), a brief used 89 to 405 of the 2,500 tokens the agent had allowed in most of the cases examined. It named the right places but showed no code for them, so the agent opened those same files whole. The brief added to the reading instead of replacing it. A plain text search also told agents things the brief did not, such as where a setting gets its default.

**Decision.** The ranked list stays as it was and is always filled first. What is left of the budget then goes to:

1. up to 14 single lines that name the target, or a code-like word in the request that is not a symbol, using at most 20% of the budget;
2. the source of listed items, best first, for items scoring 0.5 or more. A piece is shown whole or not at all, so an agent can edit from it.

The default budget rises from 1,200 to 2,500 tokens. The skill now tells the agent not to reopen what a brief shows.

**Consequences.** Briefs are longer. The files a brief finds at a given budget do not change, so the retrieval benchmark leaves the added code out and its earlier numbers still hold. Code shown beside a target counts as shown for the session. A name on more than 60 lines is skipped as too common.
