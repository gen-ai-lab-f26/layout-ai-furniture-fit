# Layout.ai Furniture Fit

Layout.ai helps renters decide where their existing furniture goes and what to buy before ordering or moving heavy pieces. It uses a measured plan to check whether proposed layouts fit and keep the entry clear.

## Slides and backup video

- [Presentation slides](https://docs.google.com/presentation/d/15PYIVckmV8uUDbTDML6-FdunDm27dftsLSPKSsuQRrA/edit?usp=sharing)
- [Backup demo video (84.7 seconds)](https://drive.google.com/file/d/1rJ2iq5Ht8dcPrewRRQlGU9lLo4zhh8qE/view?usp=sharing)

![Function 2 furnished-plan overview with two editable rooms and an unverified walking path](function2-synthetic-overview.png)

*Function 2 (5326) furnished-plan overview. The saved proposal has two editable rooms. Fit and walking paths are labeled unverified for this run.*

## Run Function 2 (5326) with your own DeepSeek key

1. [Download the updated 5326 grading ZIP](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/RUN%20-%20function2-5324.zip) and unzip it. The archive uses its original download filename and extracts to `function2-5326`. Use Node.js 22.18 or later with npm.
2. Open Terminal. Type `cd` followed by a space, drag the extracted `function2-5326` folder into Terminal, and press Return. Run `ls package.json` to confirm the folder, then run `npm ci --ignore-scripts`.
3. On macOS with zsh, run the following line by itself. Enter your own DeepSeek API key at the hidden prompt and press Return.

   ```zsh
   read -rs 'deepseek_key?DeepSeek API key: '
   ```

4. Start the app in the **same Terminal tab**.

   ```zsh
   printf '\n'
   LAYOUTAI_CLASS_DEEPSEEK_LIVE=1 LAYOUTAI_CLASS_DEEPSEEK_KEY="$deepseek_key" npm start
   ```

5. Leave Terminal running. When it prints the local address, open [the 5326 app](http://127.0.0.1:5326/) and look for **Live mode** in the footer. If port 5326 is busy, stop the other copy or add `LAYOUTAI_CLASS_PORT=5297` to the start command and open port 5297.
6. On the **Furniture Layout Engine** screen, click **Upload** to reveal three fields. Add the **Original floor plan**, the **Dimensioned floor plan**, and the matching **Geometry JSON** in millimeters. Check **These three files describe the same plan and coordinate frame**, then select **Prepare plan**.
7. Review the plan previews, check the authorization box, and select **Generate with DeepSeek**. Use a plan cleared for sharing with the provider. The live request sends the three inputs and the class prompt and catalog to DeepSeek and can incur a charge.
8. Open a room, compare the proposals, and select a layout. Where supported, inspect the walking path and drag a piece to adjust the arrangement. **Save room** applies the layout. **Save project** downloads a project file you can reopen.

### Choose a plan for grading

**Real input for proposal review.** [Download the Function 2 input packets](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/Function2-input-packets.zip), extract the ZIP, and open the `T28` folder. The ZIP also includes the legacy Ellery packet and the ARO reference set. Upload `1_original.png` as the original plan, `2_dimensioned.png` as the dimensioned view, and `3_geometry.json` as the geometry file. 5326 accepted the packet in local preparation and allows generation. Walking-path review is available. Fit remains unverified because one room type is outside the supported verification profiles. A live DeepSeek response for this packet was not tested as part of this upload.

The bundled synthetic plan is available through **Load synthetic sample**. With the live server running, **Generate with DeepSeek** sends this input to the provider using your key. The keyless install check uses the same input with **Generate with test transport** and makes no API calls.

The saved Ellery replay below is available for review. Ellery's legacy prepared plan can be loaded for proposal review, but this release cannot verify the entry geometry or certify fit for that packet. For a checked demonstration, use the bundled synthetic plan or a separate measured packet with supported geometry.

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

## Other ways to try it

- [View the saved Ellery bedroom replay](ellery-demo.html).

## What we verified

In the 5326 synthetic walkthrough, the checker flagged the entry obstruction and showed an 800 mm walking route for the passing option. The test log records five checks on the earlier 5324 release, a matched manual comparison, and observations from two uncoached testers. Both the manual method and the app produced a passing option in that synthetic comparison. Approximate geometry stays unverified, and renters should confirm measurements and clearance before buying.

[Project repository](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit) · [Evaluation log](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/blob/main/TEST_LOG.md)
