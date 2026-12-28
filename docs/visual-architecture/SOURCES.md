# Sahih al-Bukhari Digest · implementation map

The manual export contains no Gmail node. The separate scheduled workflow ships inactive.

Based on `e0b73e2bd054b6c93e4a7b2863660dcfd742158a`. These diagrams summarize selected source paths. They do not certify a deployed environment.

| Diagram | PNG | Editable SVG |
| --- | --- | --- |
| Workflow Light | [Open](workflow-light.png) | [Edit](workflow-light.svg) |
| Workflow Dark | [Open](workflow-dark.png) | [Edit](workflow-dark.svg) |
| Architecture | [Open](architecture.png) | [Edit](architecture.svg) |
| Linkedin | [Open](linkedin.png) | [Edit](linkedin.svg) |

[Shared diagram data](diagram.json) defines the labels, order, branches and source keys for both themes. The SVGs retain text. The PNGs preserve the intended typography.

## Reading the arrows

The rows below pair each transition with its implementation references. Numbers refer to the source table. Dashed connectors show conditional paths or related outcomes.

| View | From | To | Condition or operation | Sources |
| --- | --- | --- | --- | --- |
| Workflow | Start | Choose number | Skip edition gaps | 1, 2 |
| Workflow | Choose number | Arabic source | Fetch and validate | 2, 3 |
| Workflow | Arabic source | Compose email | Preview by default | 3, 4 |
| Branch | Start | Stop delivery | Invalid recipient · Before fetching | 1, 2 |
| Branch | Choose number | Skip delivery | Slot already sent · No new item | 2 |
| Branch | Arabic source | Reject response | Invalid text · No email built | 3 |
| Branch | Compose email | Gmail send | Enabled + live · Record slot with ID | 3, 4 |
| Manual export | Manual trigger | Pinned edition | Read one narration | 1 |
| Manual export | Pinned edition | Preview result | Inspect subject and HTML | 1 |
| Optional delivery | Two-hour timer | Source checks | Compose right-to-left text | 2, 3, 4 |
| Optional delivery | Source checks | Gmail | Check message ID | 2, 3, 4 |
| Overview | Choose a time slot | Check the narration | Match its number and Arabic text. | 1, 2, 3, 4 |
| Overview | Check the narration | Preview the message | Delivery stays off by default. | 1, 2, 3, 4 |

## Source references

| Key | Responsibility | Files at the reviewed revision |
| --- | --- | --- |
| 1 | Preview | [preview.json L1–153](../../preview.json#L1-L153) |
| 2 | Selection | [src/digest.mjs L2–32](../../src/digest.mjs#L2-L32) · [workflow.json L1–303](../../workflow.json#L1-L303) |
| 3 | Composition | [src/digest.mjs L33–60](../../src/digest.mjs#L33-L60) · [workflow.json L1–303](../../workflow.json#L1-L303) |
| 4 | Delivery | [workflow.json L1–303](../../workflow.json#L1-L303) |

## Boundaries

- **Manual export** — The preview needs network access to the source. It has no timer or delivery step.
- **Optional delivery** — Only an enabled production schedule can send. A missing message ID prevents recording success.
