# Layout.ai Furniture Fit

## Who it’s for

I built Function 2 for a friend who recently moved into a one-bedroom apartment. They want to arrange the furniture they already own and decide which new pieces to buy. Today, they picture where things might go, try them in the apartment, and return pieces that don’t fit. I want them to check a layout before spending money or moving heavy furniture.

## How it works

Layout.ai has two functions. **Function 1 prepares the floor plan.** It turns a raw floor plan and measurement evidence into a dimensioned view and structured geometry. **Function 2 furnishes the prepared plan.** The submitted [5326 class release](RUN%20-%20function2-5324.zip) covers Function 2 only. The renter brings a prepared set of three matching files. A future workflow would let the renter begin with one raw plan from a leasing office or listing.

1. **Upload three files.** The original floor plan provides the visual reference. The matching dimensioned view shows the measurements. The geometry JSON gives the app room boundaries, openings, and other supplied geometry in millimeters. The renter confirms that all three describe the same space.
2. **Generate and compare layouts.** In live mode, the renter authorizes one DeepSeek request to propose furniture placements using the class sample catalog. A separate geometry checker evaluates supported placements and shows where the supplied geometry supports an 800 mm walking route. The renter opens a room and compares layout options with the furniture already placed.
3. **Edit and save the furnished plan.** The renter chooses an option, drags furniture to adjust the arrangement, and saves the room. The app rechecks the working layout and returns to the furnished overview. **Save project** downloads a JSON file that preserves the arrangement and edits so the renter can reopen it later. The optional checked PDF shows the checked source proposals as generated.

## How the workflow changes

Before, my friend had to judge fit by eye and often found clearance problems after moving or buying furniture. With Function 2, they can compare two placements on the same measured plan, see which one leaves a usable route, and move a piece to see how the change affects that route. They can save the arrangement they want to try in the apartment.

## Why use it instead of plain chat?

My hypothesis is that a renter can reach a usable arrangement with fewer clearance violations. Plain chat can suggest where furniture goes. Function 2 checks the proposed placement against the measured geometry and recalculates the walking route after edits. In the synthetic demo, one option leaves a clear route and another blocks it. The plain-chat comparison in TEST_LOG.md is an early pilot. The advantage on measured apartments still needs testing.

## Where a person checks the AI

The renter confirms the dimensions and doorway geometry before generation, authorizes the live request, and inspects the furnished plan after editing. Missing or approximate geometry is labeled unverified. The renter checks clearance in the apartment before buying.

## Monthly cost for 50 users

At four live generations per user per month, 50 users would make 200 requests. Using a planning assumption of $0.05 per request, that is **$10/month for AI**. The app runs on each user’s computer and the Product Page is on GitHub Pages, so the current setup has **$0/month in app-server hosting**. Users bring their own DeepSeek keys and pay the provider directly. The keyless demo incurs no API fees. I would replace the planning assumption with measured usage and charges from a representative live run.

## How I’d reach the first 50 users

I’d start with my friend and a few recent movers in my student network. I’d observe where they get stuck preparing the files or deciding which layout to use. Then I’d share the Product Page through campus housing and renter groups, focusing on people who already have a floor plan and an upcoming furniture purchase.
