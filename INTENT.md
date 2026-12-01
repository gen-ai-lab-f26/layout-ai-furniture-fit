# Layout.ai Furniture Fit

## User and workflow

A renter deciding how to fit furniture they already own into one measured room. Today they sketch placements by hand or ask a chatbot. Start with a prepared plan in Layout.ai's internal format. The renter confirms the room geometry and doorway swing, supplies furniture dimensions and orientations, marks required and optional pieces, and chooses priorities.

## Lab scope and claim

Build a simple results viewer and improve one aspect of Function 2 ranking: prefer feasible arrangements that preserve entry circulation and usable access to furniture. Check collisions, boundaries, door swings, required routes, and required pieces before ranking. Show up to three meaningfully distinct options with a plan view, key scores, tradeoffs, and any optional omissions. If none pass, explain why. Function 1 owns raw plan upload and extraction. Prior code or data reuse is subject to course guidance.

The hypothesis is that renters reach a usable layout faster and with fewer clearance violations than with plain AI chat. Separately, test whether the revised planner improves the top recommendation over the current planner at the same search budget. The riskiest assumption is that the ranking improvement transfers to a measured room held out from tuning.

## Human review, cost and first users

The renter confirms room geometry and priorities before generation and inspects placement and clearance before acting. The planner searches and checks layouts locally. Measure runtime and report API cost per run if the final workflow makes model calls. Recruit initial testers through student and renter contacts. Reach the first 50 through campus housing and renter groups.

Observe two or three outside testers without coaching. Fix at least one failure they encounter and rerun the relevant check. See [TEST_LOG.md](TEST_LOG.md) for the planned protocol.
