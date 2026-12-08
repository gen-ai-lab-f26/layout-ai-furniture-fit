# Layout.ai Furniture Fit

Layout.ai helps renters decide where their existing furniture goes and what to buy before ordering or moving heavy pieces. It uses a measured plan to check whether proposed layouts fit and keep the entry clear.

![Function 2 furnished-plan overview with an 800 mm walking path](function2-synthetic-overview.png)

*Function 2 development screenshot using a synthetic apartment and an injected response.*

## Run Function 2 (5326) with your own DeepSeek key

1. [Download the 5326 grading archive](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/RUN%20-%20function2-5324.zip) and unzip it. The download retains its original filename for existing submission links. The extracted folder is `function2-5326`. Install Node.js 22.18 or later if needed.
2. Open Terminal. Type `cd` followed by a space, drag the extracted `function2-5326` folder into Terminal, and press Return. Run `ls package.json` to confirm you are in the app folder, then run `npm ci --ignore-scripts`.
3. On macOS with zsh, run the following line by itself. Enter your own DeepSeek API key at the hidden prompt and press Return.

   ```zsh
   read -rs 'deepseek_key?DeepSeek API key: '
   ```

4. Start the live app.

   ```zsh
   printf '\n'
   LAYOUTAI_CLASS_DEEPSEEK_LIVE=1 LAYOUTAI_CLASS_DEEPSEEK_KEY="$deepseek_key" npm start
   ```

5. Leave Terminal running and open [the local app](http://127.0.0.1:5326/). Look for **Live mode**. If port 5326 is busy, stop the other copy or add `LAYOUTAI_CLASS_PORT=5297` to the start command and open port 5297.
6. Upload the original plan, matching dimensioned view, and matching millimeter geometry JSON. Confirm the shared coordinate frame and choose **Prepare plan**. Then authorize the request and select **Generate with DeepSeek**. The plan files are sent to DeepSeek and the request can incur a charge.
7. Open a room, compare the proposals, and select a layout. Where supported, inspect the walking path and drag a piece to adjust the arrangement. **Save room** applies the layout. **Save project** downloads a project file you can reopen.

### Choose a plan for grading

The bundled synthetic plan is available through **Load synthetic sample**. With the live server running, **Generate with DeepSeek** sends this input to the provider using your key. The keyless install check uses the same input with **Generate with test transport** and makes no API calls.

The saved Ellery replay below is available for review. Ellery's legacy prepared plan can be loaded for proposal review, but this release cannot verify the entry geometry or certify fit for that packet. For a checked demonstration, use the bundled synthetic plan or a separate measured packet with supported geometry.

## Run the standalone Ellery demo without a key

[Download the Frozen Ellery Mock Demo](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/NO%20KEY%20DEMO-ellery-demo.zip) and extract it. In Terminal, open the extracted `frozen-ellery-demo` directory and run `python3 -m http.server 5212 --bind 127.0.0.1`. Open [the local demo](http://127.0.0.1:5212/). Choose the included plan image from the `assets` folder, select **Explore rooms**, then choose a bedroom or living-room layout. Use **Select & edit**, **Save room**, and **Export project** to keep your work. The demo uses the bundled approximate Ellery model and makes no provider calls.

For a quick browser-only view of three saved bedroom options, open the [Ellery replay](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/ellery-demo.html).

## Other ways to try it

- [View the saved Ellery bedroom replay](ellery-demo.html).
- [Run the earlier Function 2 Studio locally](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/tree/main/function2-studio).

## What we verified

In the 5326 synthetic walkthrough, the checker flagged the entry obstruction and showed an 800 mm walking route for the passing option. The test log records five checks on the earlier 5324 release, a matched manual comparison, and observations from two uncoached testers. Both the manual method and the app produced a passing option in that synthetic comparison. Approximate geometry stays unverified, and renters should confirm measurements and clearance before buying.

[Project repository](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit) · [Evaluation log](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/blob/main/TEST_LOG.md)
