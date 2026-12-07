# Layout.ai Furniture Fit

## First user and workflow

My first user is a friend who recently moved into a one-bedroom apartment. They want to arrange furniture they already own and decide what else to buy. Today they try pieces in the apartment and return what does not fit. With Function 2, they can confirm measurements, compare placements, and inspect clearances before moving or ordering furniture.

## What the 5324 release does

The [5324 release](function2-5324.zip) uses three prepared inputs: the original plan, a matching dimensioned view, and geometry JSON in the same millimeter frame. The renter confirms the source measurements and geometry. Extracting a measured plan from a raw image belongs to Function 1 and is outside this release.

In live mode, one authorized DeepSeek request proposes layouts using the class sample prompt and furniture catalog. An independent geometry checker evaluates supported placements, including boundaries, overlap, and access. The workspace shows walking routes where the supplied evidence supports an 800 mm check. It labels missing or approximate evidence as unverified. The renter can compare room options, edit the working arrangement, save and reopen a project, and export a PDF of the checked source proposals. The saved project preserves edits.

## Claim and human review

My hypothesis is that a renter can get to a usable arrangement with fewer clearance violations than with plain AI chat. The studio provides a consistent geometry check and rechecks the working layout after edits. The renter reviews the supplied geometry, authorizes each live request, and verifies on-site clearance before buying. The [test log](TEST_LOG.md) records a synthetic pilot with the earlier Studio. It does not establish a performance advantage on measured apartments.

## Cost and first 50 users

The keyless synthetic install check costs $0 in provider fees. Live mode uses the grader’s or renter’s own server-side key and is billed for the authorized request. The class ZIP’s live cost per run is unmeasured. The plan is to record the provider’s token usage and actual charge for a representative measured packet. I would recruit the first renters through student housing and renter contacts, then use campus housing and renter groups to reach 50 people who can bring a measured plan.
