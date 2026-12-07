# Layout.ai Furniture Fit

Layout.ai helps renters decide where their existing furniture goes and what to buy before ordering or moving heavy pieces. It uses a measured plan to check whether proposed layouts fit and keep the entry clear.

## Try it

- [View the saved Ellery bedroom replay](ellery-demo.html).
- [Run Function 2 Studio locally](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/tree/main/function2-studio). The bundled sample fills the original plan, dimensioned plan, and geometry JSON inputs. Choose **Prepare plan**, authorize test generation, and open **Checked options**. You can edit the passing layout, save it, or export a PDF.

## What we verified

In the synthetic walkthrough, the checker excluded a proposal that blocked the entry and retained an option with an 800 mm route. The local studio defaults to a keyless mock. Optional DeepSeek mode requires a local server-side key and explicit approval. Approximate geometry stays unverified, and renters should confirm measurements and clearance before buying.

[Project repository](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit) · [Evaluation log](https://github.com/gen-ai-lab-f26/layout-ai-furniture-fit/blob/main/TEST_LOG.md)
