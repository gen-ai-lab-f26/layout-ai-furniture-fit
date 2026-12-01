# Layout.ai Furniture Fit

## User and workflow

The first user is a friend who recently moved into a one-bedroom apartment and wants to arrange existing furniture and decide what to buy. Today they buy and try pieces in the room, then return what does not fit. Use the building plan, verify it against apartment measurements, and prepare it in Layout.ai’s internal format. The renter confirms the room geometry and doorway swing, supplies furniture dimensions and orientations, marks required and optional pieces, and chooses priorities.

## Lab scope and claim

Build a simple results viewer and improve one aspect of Function 2 ranking: prefer feasible arrangements that preserve entry circulation and usable access to furniture. Check collisions, boundaries, door swings, required routes, and required pieces before ranking. Show up to three meaningfully distinct options with a plan view, key scores, tradeoffs, and any optional omissions. If the bounded search finds no qualifying option, report that outcome and flag unresolved geometry or routes where relevant. Function 1 owns raw plan upload and extraction. Prior code or data reuse is subject to course guidance.

The hypothesis is that renters reach a usable layout faster and with fewer clearance violations than with plain AI chat. Separately, test whether the revised planner improves the top recommendation over the current planner at the same search budget. The riskiest assumption is that the ranking improvement transfers to a measured room held out from tuning.

The checker applies the project’s 800 mm minimum and 900 mm preferred route widths. The current ranker scores comfort and spare route width after hard checks, then keeps the best candidate in each main-piece wall, facing, and position family.

## Human review, cost and first users

The renter confirms room geometry and priorities before generation and inspects placement and clearance before acting. The current planner runs locally and deterministically, with zero API cost. Measure end-to-end runtime. DeepSeek is a separate experiment. Whether the deterministic prototype alone meets the course’s AI requirement remains open. Recruit initial testers through student and renter contacts. Reach the first 50 through campus housing and renter groups.

Observe two or three outside testers without coaching. Fix at least one failure they encounter and rerun the relevant check. See [TEST_LOG.md](TEST_LOG.md) for the planned protocol.
