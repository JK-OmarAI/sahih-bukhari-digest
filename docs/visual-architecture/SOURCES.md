# V2 implementation map

The [editable model](diagram.json) describes the local review branch. The diagrams show independent release and delivery paths. The manual preview uses three built-in examples, with no HTTP, timer or mail transport.

| Key | Diagram step | Implementation |
| --- | --- | --- |
| 1 | Release and schedule | [refresh, official](../../scripts/refresh.py) and [Every two hours / Delivery settings](../../build.mjs) |
| 2 | Check citation and reserve | [build and windows](../../scripts/refresh.py), [keys, stageHistory and dispatch](../../src/ledger.mjs) |
| 3 | Verify content and parts | [compose, render and verify](../../src/digest.mjs), [Verify before sending](../../build.mjs) |
| 4 | Acknowledge or block | [Send via Gmail and Record success](../../workflow.json), [gateway](../../src/gateway.mjs), [dispatch](../../src/ledger.mjs) |

[Workflow SVG](workflow-dark.svg) · [Architecture SVG](architecture.svg) · [Private review illustration](linkedin.svg)

The loop from Record success returns to verification for the next part. Invalid data, unresolved sends and exhaustion stop delivery. A manual run cannot enter the scheduled path. See [recovery](../OPERATIONS.md) and [isolated test](../../scripts/isolated.mjs). Generated using the BLACKWALL Visual Architecture V1 renderer with shared typography. No production activity is represented.
