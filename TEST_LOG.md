# Function 2 Evaluation Log

Status: engineering baseline verified. Course evaluation is planned.

## Engineering verification · Dec 3, 2026

- The frozen Function 2 baseline matched all 23 manifest checksums. The CLI example ran, all 19 regression tests passed, and the TypeScript check passed.
- An isolated desk-access geometry experiment passed two synthetic tests and type-checking. The experimental ranking tie-break remains outside the planner.
- The five course checks, plain-chat comparison, and outside renter tests are pending.

## Baselines

| Baseline | Protocol | Record |
| --- | --- | --- |
| Plain AI chat · course baseline | In a fresh chat, give the model the same measured plan, furniture sizes and orientations, required and optional pieces, and priorities. Ask for up to three arrangements with enough placement and orientation detail to check them. Allow clarifications under the same timing rules as the prototype. | Model and version, prompt, time from inputs to first usable arrangement, geometry violations, and whether the output was checkable. Record no usable result if geometric details are insufficient or none pass. |
| Frozen Function 2 checkpoint · engineering baseline | Use the frozen offline checkpoint and record the revised build before scoring. Use the same internal plan, furniture, priorities, candidate or evaluation budget, and seed if applicable. Run both on a measured studio and a separate measured bedroom. Keep the bedroom out of tuning. | Versions, fixture IDs, budget, feasible counts, top option’s entry and furniture access, comfort and spare route width under a common scoring rubric, distinct placement families, runtime, and renter preference with versions hidden where practical. |

Use the same geometry criteria for every sufficiently specified result. A usable arrangement fits all required pieces within the room without collisions or blocked door swings or required routes. Use the project thresholds of 800 mm minimum and 900 mm preferred. Record confirmed, blocked, and unresolved route results separately. Log comfort separately from hard violations. Record renter confidence alongside time and clearance violations. Use the same timing cap for both user workflows, recording a timeout if neither produces a usable result before the cap. Label synthetic variants and keep identifying room or tester details out of the public log.

## Five planned checks

| # | Case | Input and success criteria | Status |
| --- | --- | --- | --- |
| 1 | Measured studio fit | Use a real measured studio with known obstacles and a short furniture list. Confirm that every displayed option fits the required pieces and clears the door swing and required routes. Compare time and violations against plain chat. | Planned |
| 2 | Held-out measured bedroom | Use a separate bedroom excluded from tuning. Confirm the bed's headboard orientation and usable access to the desk. At equal search budget, compare whether the revised top option preserves access and which option a reviewer prefers. | Planned |
| 3 | Tight entry and wardrobe access | Use a labeled variant with a wardrobe near the entry. Reject blocked door swings or required paths. Where two layouts pass, prefer the one with better entry and wardrobe access and state the tradeoff in the viewer. Compare current and revised rankings. | Planned |
| 4 | Required vs. optional furniture | Use a labeled constrained case where a required bed fits but an optional desk would block a required route if included. Confirm the bed stays, the route remains usable, and the viewer explicitly reports the omitted desk. | Planned |
| 5 | Adversarial overcrowding | Use a labeled measured-room variant whose required pieces cannot all fit, such as two beds with a combined footprint larger than the room. Confirm that the product reports no qualifying option within the search budget, retains the required status of all pieces, and explains what the renter could change. | Planned |

## Outside testers

Recruit two or three people outside the project. Give each a prepared real room case and the same task, then let them use the viewer without coaching. Observe whether they can confirm the inputs, choose a layout or explain why none works, and identify a tradeoff. Record tester role or alias, date, task, time, outcome, and where they got stuck.

## Failure and retest

After testing, record one observed failure, which input and workflow exposed it, what changed, and the result of rerunning the case. Record any limits that remain.

## Demo case

The [Ellery bedroom replay](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/ellery-demo.html) shows saved results from a previously used case. Use a separate measured room for held-out evaluation. DeepSeek is a separate experiment from this deterministic comparison.

### Function 2 Studio offline engineering check (Dec 6, 2026)

A clean export of the review branch installed from the lockfile and passed all nine automated workspace tests. These cover the injected provider response, route finding, checked edits, invalid moves, and reopening a saved project. In the browser, the synthetic sample filled all three inputs and submitted through the upload form. The unverified results showed an entry-blocking proposal with no 800 mm route. The checked results listed only the passing layout and exposed its PDF download. The run made zero live provider calls. This was an engineering check using a synthetic plan.
