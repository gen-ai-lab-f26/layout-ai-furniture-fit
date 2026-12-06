# Function 2 checked PDF mock

This class-safe port of the manual Function 2 flow runs locally in a browser. It retains the three-file intake, waiting screen, original proposal and geometry checks, and accepted-layout PDF renderer. The two synthetic fixtures generate their own PNG or PDF references and geometry JSON. The furniture catalog and mock prompt are authored class samples.

## Run

From a clean checkout of the review branch, use Node.js 22.18 or newer:

```sh
cd function2-checked-pdf
npm ci
npm test
npm start
```

Open the loopback URL printed by the server. Click **Living-room sample (PNG)** or **Living + bedroom sample (PDF)** to fill the three upload slots. Confirm that the views match the geometry if the checkbox is clear, then click **Run**. The app briefly shows the wait state, lists findings for the checked proposals, and offers **Download PDF** for the accepted layout. Use the exact bundled geometry briefs for the offline mock. The original and dimensioned inputs accept PNG, JPEG, or a one-page PDF up to 8 MiB each. The third input is a geometry brief in millimeters, up to 512 KB.

The living fixture rejects a candidate that interferes with a modeled door swing. The bedroom fixture rejects a candidate that blocks the sliding wardrobe operation strip. Checks are conditional on the declared geometry and supported room and furniture profiles. The matching-aperture route check covers the rooms supplied in the brief. The visual files are references. Their hashes establish file identity.

The app uses a delayed offline response and requires no credentials. The Ellery Product Page replay displays previously saved results. PR #1 covers a separate one-room mock CLI.
