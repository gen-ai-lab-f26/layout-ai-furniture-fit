# Layout.ai Furniture Fit

Layout.ai helps renters decide where their existing furniture goes and what to buy before ordering or moving heavy pieces. It uses a measured plan to check whether proposed layouts fit and keep the entry clear.

## Run Function 2 (5324) for grading

[Download the verified 5324 ZIP](https://raw.githubusercontent.com/gen-ai-lab-f26/layout-ai-furniture-fit/main/function2-5324.zip), extract it, and open Terminal in the extracted `function2-5324` folder. Use Node.js 22.18 or later and npm.

```sh
npm ci --ignore-scripts
npm start
```

Open [the local app](http://127.0.0.1:5296/). For a keyless install check, choose **Load synthetic sample**, **Prepare plan**, and **Generate with test transport** after checking the authorization box.

For a live DeepSeek run, follow the server-side key setup in the archive’s `function2-5324/README.md`. Upload the original plan, matching dimensioned view, and matching millimeter geometry JSON. Confirm the coordinate frame, prepare the plan, and authorize **Generate with DeepSeek**. Use a measured packet cleared for sharing with the provider. Live requests can incur charges.

## Other ways to try it

- [View the saved Ellery bedroom replay](ellery-demo.html).
- [Run the earlier Function 2 Studio locally](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/tree/main/function2-studio).

## What we verified

In the synthetic walkthrough, the checker excluded a proposal that blocked the entry and retained an option with an 800 mm route. Approximate geometry stays unverified, and renters should confirm measurements and clearance before buying.

[Project repository](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit) · [Evaluation log](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/blob/main/TEST_LOG.md)
