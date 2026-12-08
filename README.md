# Layout.ai Furniture Fit

It helps a renter decide where to put existing furniture and which new pieces fit in a measured room.

- **Project owner:** Edison Jiang ([edisonjiang512](https://github.com/edisonjiang512))
- **Product Page:** [Layout.ai Furniture Fit](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/)
- **Status:** Prototype in development. The [Ellery bedroom replay](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/ellery-demo.html) shows saved layouts and recorded checks.

## Run Function 2 (5326) for grading

[Download the 5326 grading archive](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/RUN%20-%20function2-5324.zip), extract it, and open Terminal in the extracted `function2-5326` folder. Use Node.js 22.18 or later and npm. The download retains its original filename so existing submission links still work. It extracts to `function2-5326`.

```sh
npm ci --ignore-scripts
npm start
```

Open [the local app](http://127.0.0.1:5326/). For a keyless install check, choose **Load synthetic sample**, **Prepare plan**, and **Generate with test transport** after checking the authorization box.

For a live DeepSeek run, follow the server-side key setup in the archive’s `function2-5326/README.md`. Upload the original plan, matching dimensioned view, and matching millimeter geometry JSON. Confirm the coordinate frame, prepare the plan, and authorize **Generate with DeepSeek**. Use a measured packet cleared for sharing with the provider. Live requests can incur charges.

## Download the real input cases

[Download all three Function 2 cases](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/Function2-input-packets.zip). The ZIP includes separate folders and a file-by-file guide. **T28** and **Ellery** can be prepared in 5326 for live proposal review, with fit unverified. **ARO** is a reference set that still needs a matching geometry JSON. Keep each case's files together when uploading.

## Run the standalone Ellery demo without a key

1. [Download the Frozen Ellery Mock Demo](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/NO%20KEY%20DEMO-ellery-demo.zip). Double-click the ZIP in Finder. The extracted `frozen-ellery-demo` folder contains `index.html` and an `assets` folder.
2. Open **Terminal** with **⌘ Space**, type **Terminal**, and press Return.
3. Type `cd` followed by a space. Drag the extracted **frozen-ellery-demo folder itself** from Finder into Terminal, then press Return.
4. Run `ls index.html`. It should print `index.html`. With Python 3 installed, start the local server:

   ```sh
   python3 -m http.server 5212 --bind 127.0.0.1
   ```

5. Leave Terminal running and open [http://127.0.0.1:5212/](http://127.0.0.1:5212/) in a browser.
6. Click **Choose a floor plan** and select `assets/ellery-source-context--w6MMufO.png` from the extracted folder. This loads the bundled model. Click **Explore rooms**, choose **Bedroom** or **Living / dining**, then select **Select & edit**. Use **Save room & return to overview** and **Export project** to keep the arrangement.
7. Press **Ctrl+C** in Terminal when finished.

This prepared walkthrough uses approximate geometry and makes no provider calls. No API key is required.

For a quick browser-only view of three saved bedroom options, open the [Ellery replay](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/ellery-demo.html).

## Earlier deterministic prototype

Start with a prepared, measured room that includes its boundary, doors and swings, and known windows and fixed obstacles. The renter confirms the plan, marks furniture as required or optional, and chooses their priorities.

Function 2 models the room and fixed-size furniture as polygons in millimeters. It searches a finite grid of positions and rotations, including wall-aligned candidates, using a bounded coarse-to-fine search. Missing scale or required geometry prevents a fit claim. The search can miss feasible arrangements.

The geometry checker rejects boundary violations, overlaps, and blocked entry or access zones. A widest-path check uses conservative and optimistic bounds to classify required routes as confirmed, blocked, or unresolved. The project test policy uses 800 mm minimum and 900 mm preferred. The finer route fallback is experimental and outside the current execution path.

Among candidates that pass hard checks, the ranker scores comfort and spare route width on the tightest required route. It groups candidates by the main piece’s wall, facing, and position and shows the best-scoring option per family, up to three. This earlier engine runs deterministically without a model call.

The prototype covers placement, ranking, and results review for one room. Raw floor-plan upload and extraction belong to Function 1.

## Evaluation

Compare the complete workflow with plain AI chat. Separately, compare the revised ranking with the current planner at the same search budget. The [test log](TEST_LOG.md) records the synthetic comparison and the course evaluation protocol.

## Repository guide

| Item | What it contains |
| --- | --- |
| [RUN - function2-5324.zip](RUN%20-%20function2-5324.zip) | Current runnable Function 2 (5326) release for grading. The download filename preserves existing submission links. Download and extract it for prepared-plan intake, walking paths, layout editing, and saved projects. |
| [function2-studio/](function2-studio/) | Earlier runnable Studio with the synthetic checker walkthrough and PDF export. |
| [INTENT.md](INTENT.md) | Product brief covering the target renter, workflow, and evaluation hypothesis. |
| [TEST_LOG.md](TEST_LOG.md) | Evaluation methods, observed results, and checks still outstanding. |
| [docs/index.md](docs/index.md) | Source for the public Product Page and grading instructions. |
| [docs/ellery-demo.html](docs/ellery-demo.html) | Saved Ellery bedroom walkthrough using recorded layouts. |
| [docs/_config.yml](docs/_config.yml) and [docs/_layouts/default.html](docs/_layouts/default.html) | GitHub Pages settings and the site layout. |
| [AGENTS.md](AGENTS.md) | Repository conventions for coding assistants. |
| [.env.example](.env.example) | Example environment configuration from the class template. For 5324 key setup, use the README inside the archive. |
| [.gitignore](.gitignore) | Excludes local dependencies, build outputs, and secrets from Git. |

### Earlier branches

- [function2-checked-pdf](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/tree/function2-checked-pdf) preserves the earlier checked-PDF prototype.
- [function2-offline-mock](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/tree/function2-offline-mock) preserves the earlier offline mock under [PR #1](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/pull/1).
