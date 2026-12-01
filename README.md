# Layout.ai Furniture Fit

A solo final project for NYU Stern's Generative AI in Business Lab (TECH-UB 41, Fall 2026). It helps a renter decide how to arrange furniture they already own in one measured room.

- **Project owner:** Edison Jiang ([edisonjiang512](https://github.com/edisonjiang512))
- **Product Page:** [Layout.ai Furniture Fit](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/)
- **Status:** Prototype in development. Run instructions and a demo link will be added when available.

## Prototype scope

Start with a prepared, measured room that includes its boundary, doors and swings, and known windows and fixed obstacles. The renter confirms the plan, marks furniture as required or optional, and chooses their priorities.

The placement engine checks each candidate for collisions, boundary crossings, blocked door swings or required paths, and missing required pieces. The lab focuses on one ranking improvement: favor layouts whose entry route and furniture remain usable. A simple viewer shows up to three distinct feasible layouts, highlights tradeoffs, and identifies any optional pieces left out. If no arrangement passes, it explains the constraint and lets the renter revise the furniture list.

The prototype covers placement, ranking, and results review for one room. Raw floor-plan upload and extraction belong to Function 1.

## Evaluation

Compare the complete workflow with plain AI chat. Separately, compare the revised ranking with the current planner at the same search budget. The [test log](TEST_LOG.md) defines five planned checks and the protocol for two or three uncoached outside testers.

## Project files

| File | Purpose |
| --- | --- |
| [INTENT.md](INTENT.md) | Product brief and evaluation claim |
| [TEST_LOG.md](TEST_LOG.md) | Baselines, checks, tester observations, and fixes |
| [docs/index.md](docs/index.md) | Public Product Page source |
| [AGENTS.md](AGENTS.md) | Instructions for coding agents working in this repo |
| [.env.example](.env.example) | Environment variable names. Keep real keys in a local .env file. |
