# F04: Brief and token budget

Status: done in v0.1.0, extended in v0.3.0 and v0.4.0

## Behavior

`wakemap brief <target>` accepts a file path, a symbol, or a plain question. It tries them in that order; a question uses up to 3 of the best matches that do not overlap as targets.

The output has the target's source first, then other items by rank, each with location, signature and reason:

    target  src/orders/service.ts:40-72  createOrder(input: OrderInput): Order
    <source lines>

    read next
    src/orders/controller.ts:18-31  postOrder(req, res)  calls target
    migrations/004_orders.sql:1-44  file  changed together in 8 of 10 commits
    tests/orders.test.ts:1-60       file  tests target in line 12

    also related: src/orders/export.ts, src/reports/daily.ts
    also mentioned in: docs/orders.md

    other lines with createOrder
    docs/orders.md:12: Call `createOrder` once per basket.

    code of the items above
    src/orders/controller.ts:18-31
    <source lines>

    ~640 of 2500 tokens | 4 lower-ranked items without detail | history: ok

- **also related** lists the paths of items that did not fit in detail. **also mentioned in** lists files that contain the target's name as text, such as docs. Together they use at most 20% of the budget. For a method, its type's name must appear in the file too.
- `--budget N` sets the limit. The default is 2,500 and the minimum is 200.
- Tokens are estimated as characters divided by 3.5, and the whole output counts, including the footer. F07 checks this estimate against a real tokenizer.
- Target source may use up to 60% of the budget, so there is always room for what to read next.
- A test file names up to 4 of the tests that touch the target, with their lines.
- A test file that names the target only as text, for example because it runs a command, joins the list as `test that mentions target`. At most 3 do, those with the most matching lines first, and they rank just below a direct code link (ADR-0007).
- Three or more items from one file that are listed only because the target calls them share a line: `src/orders/service.ts  called by createOrder: total:12-18, LIMIT:4`. With `--json` they stay separate.
- Items lose their detail whole, lowest rank first.
- Whatever the list leaves of the budget goes first to single lines that name the target or a code-like word in the request (at most 14, and 20% of the budget), then to the code of listed items scoring 0.5 or more. Code is shown whole or not at all, and never twice in a session (ADR-0008).
- `--json` prints the same content as data.

## Edge cases

- A target too large for the budget shows its signature, line range and an outline of its members instead of its source. Any members left out are counted.
- An ambiguous symbol prints the candidates and exits with code 2.
- No match exits with code 1 and suggests a plain search.
- Skipped files and ambiguous references are counted in the footer when there are any.

## Acceptance checks

1. Estimated size never exceeds the budget, tested from 200 to 5,000 tokens.
2. Every item has a reason and a line range that matches the file on disk.
3. An item with two signals outranks the same item with one.
4. The same repository state gives identical output each time.
5. With `--no-history`, no item cites history.
6. Code beside the target matches the file on disk and never pushes an item off the list.
