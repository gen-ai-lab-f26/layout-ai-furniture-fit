# Layout.ai Function 2 Studio

This local browser app packages the frozen Function 2 starter’s upload, proposal review, geometry checker, editor, archive and PDF workflow. The example prompt and catalog are independently authored for class. The existing GitHub Pages replay and the earlier one-room mock remain separate.

## Run from a fresh checkout

Requires Node.js 22.18 or later and npm. Run these commands from the class repository root.

```sh
cd function2-studio
npm ci --ignore-scripts
npm test
npm start
```

Open [the local studio](http://127.0.0.1:5298/). Load the synthetic sample, then choose **Prepare plan**. The sample fills the same three inputs as a manual upload. Check **Authorize injected test generation** and select **Generate with test transport**.

The sample returns two proposals. The geometry checker accepts the wall-backed sofa and media console and rejects the entry-blocking proposal. Open **Checked options** to select and edit the passing layout or view **PDF result**. Use **Save project** and the file input under **Reopen a saved project** to restore a project. Local project files include the uploaded plan images, geometry, and generated reply.

## Input and verification scope

Upload the original view and dimensioned view as PNG, JPEG or a single-page PDF, plus geometry JSON in the same measured coordinate frame. The app uses supplied geometry and does not infer dimensions from the images. Walking-path and door-swing overlays depend on the geometry provided. Missing or approximate evidence stays visibly unverified. Physical fit, unsupplied routes, and site measurements require manual review.

The default mock generates only for the bundled synthetic packet. It makes no provider calls. Optional live mode runs locally and needs `LAYOUTAI_CLASS_DEEPSEEK_LIVE=1` and a server-side `LAYOUTAI_CLASS_DEEPSEEK_KEY` in the launch environment. Keep the key in your local secret manager or shell environment. The browser requires authorization for each generation, which sends the two plan images, geometry JSON, and the class sample catalog and prompt to DeepSeek. Live provider acceptance was not exercised in class QA. GitHub Pages serves the public replay, while this studio runs on a local server.
