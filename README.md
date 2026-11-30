# Layout.ai Furniture Fit

A solo final project for NYU Stern's Generative AI in Business Lab (TECH-UB 41, Fall 2026). Built for renters deciding what furniture they can bring into one room.

- **Project owner:** Edison Jiang ([edisonjiang512](https://github.com/edisonjiang512))
- **Product Page:** [Layout.ai Furniture Fit](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/)
- **Status:** Prototype in development. The live app link and run instructions will be added once the workflow is ready to test.

## How it works

1. Enter the room dimensions, doorway position, and furniture sizes.
2. Describe what you want to keep or prioritize. The AI proposes editable preferences for you to confirm.
3. The existing Layout.ai placement engine searches for up to three arrangements and checks for overlap and doorway clearance. Review the candidates before moving furniture. If the planner finds no valid arrangement, revise the furniture list and try again.

The lab project reuses the existing placement engine and builds the one-room input, confirmation, and results workflow around it. Renters supply and confirm the measurements.

## Evaluation plan

Compare the prototype with a plain AI chat given the same room dimensions, doorway position, and furniture list. Measure time to a usable arrangement and count clearance violations. Run five structured checks, including a deliberately overcrowded room. Observe two or three outside testers using the prototype without coaching, then fix and retest at least one failure they find. Record the results in the test log.

## Project files

| File | Purpose |
| --- | --- |
| [INTENT.md](INTENT.md) | Product brief, scope, and evaluation claim |
| [TEST_LOG.md](TEST_LOG.md) | Baseline, structured checks, outside testing, and fixes |
| [docs/index.md](docs/index.md) | Public Product Page source, published from main / docs |
| [AGENTS.md](AGENTS.md) | Instructions for coding agents working in this repo |
| [.env.example](.env.example) | Environment variable placeholders. Keep real keys in a local .env file. |
