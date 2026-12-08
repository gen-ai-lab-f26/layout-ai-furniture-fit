# TEST_LOG.md — Layout.ai

**Date:** December 8, 2026  
**Project:** Check whether an apartment layout is usable before buying or moving furniture.  
**Test status:** Engineering checks, a matched manual comparison, and a preliminary plain-chat comparison are documented. Three tester observations are documented. The project owner confirmed that T1 and T2 used the app without coaching. T3 received help restarting. The failure-and-retest evidence comes from a private follow-up build. A matched live comparison remains open.

## 1. Builds and what we tested

- **Class build: Function 2 (5324).** Starts with a prepared plan and matching geometry. The class-safe synthetic browser run used two fixed proposals through an injected test transport, not a live DeepSeek call.
- **Earlier comparison build: class studio, commit `c3f86f4`.** Fictional living room and hall. The baseline comparison below uses this build.
- **Private follow-up: connected workflow v1 (5361 → 5362).** Starts with one raw upload and automatically hands off three verified artifacts. The end-to-end browser proof used a synthetic floor plan, saved extraction observations, and an injected furniture proposal. It did not use live DeepSeek or prove extraction accuracy on real uploads. This follow-up is not a claim about what is included in the class release.

## 2. Baseline comparison: plain AI chat

**Task.** On the same fictional living room and hall, find an arrangement with a required **1500 × 900 mm loveseat**, an optional **1400 × 400 mm console**, and an **800 mm access route**. Judge outputs on actual dimensions, boundary fit, access, and whether the proposal is precise enough to check, rather than how good the explanation sounds.

| | Plain AI chat | Layout.ai class studio |
| --- | --- | --- |
| Setup | Fresh Gemini chat, Auto (exact model unrecorded). Gave the room/opening dimensions, access targets and furniture dimensions. | Same room and furniture brief in the studio; two injected candidates. |
| Output | Three proposals with coordinates and orientations. All three passed the footprint check. | Two candidates; one checked and one rejected at the entry. |
| Same-check result | None of the original rectangle outputs qualified as checked because this profile expected wall anchors. Converting the same coordinates to equivalent wall anchors, **without moving or rotating the furniture**, made all three pass the supported checks. | The app applied the checks before marking an option checked and offering a checked export. |
| What we learned | Plain chat can produce usable ideas. It needed a format conversion before this app could check them. | The app's demonstrated advantage is repeatable validation and an editable result, not better layout taste or faster generation. |

**Fairness and limits.** The task, sizes and pass criteria were shared. The chat got a text description with an inward-opening door; the studio geometry had the same opening but no swing arc. The studio used fixed proposals, and comparable timing wasn’t recorded. This is a preliminary baseline, not a matched test of live models. For a fair timed follow-up, use the exact same prepared geometry and door evidence in both arms, ask for the same number of placements, apply the same checker without moving pieces, and record time to first checkable and first passing layout, extra turns, and manual conversion work. Set the same time limit before either run. Record `not checkable` separately from `fails fit`.

### Matched manual baseline on 5324 · Dec 8, 2026

**Task and inputs.** Find one usable furniture arrangement for the bundled synthetic living room and hallway. Both methods used the same millimeter geometry, door openings, access targets, required 1500 × 900 mm loveseat, optional 1400 × 400 mm console, and 800 mm access criterion. I placed pieces by hand from the dimensions, then scored that arrangement and both bundled studio proposals with the same checker from the 5324 source archive. I made no adjustments after scoring.

| Method | What I tested | Observed result |
| --- | --- | --- |
| Manual placement | Loveseat flush against the west wall at a 2400 mm offset. Console flush against the south wall at a 3400 mm offset. Both pieces were included. | **1 of 1 passed** the supported fit and access checks. |
| 5324 keyless sample | Two fixed proposals supplied by the bundled test transport. | **1 of 2 passed.** The rejected sofa exceeded a free wall span at the entry. |

Both methods produced a usable arrangement in this synthetic case. The studio demonstrated automatic rejection of an entry-side placement. The run did not measure time, compare like-sized proposal sets, or exercise live DeepSeek generation, so the counts do not establish a quality or speed advantage.

## 3. Structured checks

| ID / build | Input and expected behavior | Observed result |
| --- | --- | --- |
| C1 / 5324 | Supply the original plan, dimensioned view and geometry in one frame. The app should show both plan views and accept the packet. | **Pass.** Synthetic sample populated all three inputs and opened the prepared plan. |
| C2 / class studio | Place the required loveseat and optional console inside the room without blocking access. | **Pass.** One arrangement was accepted and the checked PDF was available. |
| C3 / class studio | Move a console across the usable boundary. The checker should reject it, not clip it visually and count it as fit. | **Pass.** Candidate rejected as `outside_usable_floor`. |
| C4 / class studio | Omit the optional console; keep the required loveseat. | **Pass.** Checker accepted the layout. This does not prove the UI explains omissions or that a model will consistently prioritize required items. |
| C5 / 5324 **(adversarial)** | Give the app an entry-side furniture placement that blocks access. It should not be marked checked. | **Pass.** The clear option showed an 800 mm route; the blocked option showed no 800 mm route to either modeled target and was not a checked export. |
| C6 / 5324 | Choose a passing room option, save it, then resume. | **Pass.** The room editor opened with furniture and route visible; save returned to Overview, and Resume last result restored the arrangement. |
| C7 / connected v1 | Upload one synthetic PDF, then accept the test proposal, move the sofa 20 mm, save and reopen in a fresh browser session. | **Pass offline.** One upload, one exact server-side Prepare, one checked injected layout, and the edit persisted. Zero real provider calls. |
| C8 / connected v1 **(adversarial)** | Upload a low-evidence plan with no defensible scale or entry, then reload. There should be no handoff or repeated submission. | **Pass.** The page stayed in Review, offered no Function 2 handoff, and reload did not repeat the upload. A separate two-page PDF was also rejected before extraction. |
| C9 / 5324 | Place the console so its footprint crosses the usable room boundary. | **Pass.** The 5324 checker returned `outside_usable_floor` and exposed zero checked layouts. |
| C10 / 5324 | Remove the optional console from the passing proposal while keeping the required loveseat. | **Pass.** The 5324 checker accepted one layout. Omission messaging was outside this check. |

## 4. Real failure, fix and retest in a private follow-up

- **Observed failure (real plan, private 5326):** A model-extracted bedroom wall was labeled as facing out of the room. The preview still drew an unchecked proposal. A bed assigned to the bedroom appeared on the living-room side of the wall. The saved packet and project let us reproduce it without paying for another run.
- **Cause:** The geometry checker correctly rejected the wall face, but the older preview fallback still allowed unchecked geometry to look like a furnishable plan. This was not simply a wrong bedroom label.
- **Fix (isolated successor builds):** Separate review-only previews from checked plans. Preflight now withholds generation when the geometry is not exact; the extraction instructions also define a wall face as pointing **into** its own room. The connected workflow rechecks the exact three artifacts before transfer.
- **Retest:** The original saved bad packet reproduced the boundary error. The strict version kept it unverified and blocked generation without a provider call. The valid synthetic packet still passed and reached the editor. This confirms the display/gating fix; it does **not** mean a fresh live extraction of that real plan now succeeds. No change to the public class release is implied by this separate private follow-up.

## 5. Outside testers: record and what remains

Existing project notes contain **grouped feedback**: slow generation, furniture outside the room or across paths, and difficulty saving or retrieving a receipt after an interruption. Those notes do not identify which person did each task or confirm that they used the app without coaching. They are useful leads, but they do not yet count as two or three individual sessions. Three individually reported observations are recorded below. The project owner confirmed that T1 and T2 used the app without coaching. Coaching status for T3 before the stall remains unconfirmed, and the project owner helped T3 restart afterward. Automated browser runs and author testing do not count as outside testers.

**Protocol for future sessions.** Give each outside tester this task: “Using this prepared plan, decide whether the seating fits without blocking the entry. Choose one layout, make one edit, and save it. Reopen your saved work. Tell me which layout you chose and why.” Give only the starting link, input files or sample name, and task. Do not demonstrate the controls. Capture any help separately rather than recording a coached completion as uncoached.

| Tester alias | Date / build | Uncoached? | Finished choosing, editing, saving and reopening? | Time / observed friction / comment |
| --- | --- | --- | --- | --- |
| T1 | Dec 6, 2026 / demo (build unrecorded) | Yes, confirmed by the project owner | Not recorded | While the app was generating, T1 wasn't sure where to go next. The screen didn't appear to progress, so T1 thought the app was stuck. Elapsed time wasn't recorded. |
| T2 | Dec 7, 2026 / complete Function 2 workflow (build number unrecorded) | Yes, confirmed by the project owner | Saved and reopened; could not complete the furniture edit. | Furniture would not drag during the workflow. Saving and reopening did not restore drag. Elapsed time wasn't recorded. |
| T3 | Dec 7, 2026 / complete Function 2 workflow (build number unrecorded) | Before stall: not confirmed. Restart: assisted. | Stopped at step 2; could not quit; restarted with help. No receipt was recovered from the original run. | The run appeared stuck, and T3 could not exit from the UI. The project owner helped restart. Error cause and elapsed time were not established. |

**Follow-up for T1:** The project owner suspects a long generation time contributed, but we did not time the run and have not established the cause. Test two things separately: measure actual runtime, and check whether a tester can tell that processing is still active without coaching. A visible timer and stage label may help even before generation gets faster.

**Follow-up for T2:** The project owner suspected the engine was stuck; the cause has not been confirmed. Reproduce with the same plan and build, check whether the item can be selected and moved, and retest the same action before and after save/reopen. Record a failure separately from a move the app intentionally rejects.

**Follow-up for T3:** After the stall and missing diagnostic, the project owner added a **Download run receipt** control available on the failure screen. A separate screenshot confirms the control appeared on the failure screen. Receipt download and recovery after an interruption still need a retest. The original stall and missing receipt remain unresolved. Next retest: simulate a stalled/failed run, download the current receipt without restarting, confirm it records the stage and outcome, and test whether there is a usable way to leave the screen.

## 6. Evidence and limits

This log draws on the class studio's Dec 7 baseline/check notes, the 5324 release verification, the saved failure replay and follow-up report, and the connected v1 browser test receipt. No personal tester names, private floor plans, API keys, or account records are included. The results support checked fit and editing on the tested cases. They do not establish general room extraction accuracy, live provider reliability, or independent usability until the remaining tests are done.
