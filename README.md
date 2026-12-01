# Layout.ai Furniture Fit

It helps a renter decide where to put existing furniture and which new pieces fit in a measured room.

- **Project owner:** Edison Jiang ([edisonjiang512](https://github.com/edisonjiang512))
- **Product Page:** [Layout.ai Furniture Fit](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/)
- **Status:** Prototype in development. The [Ellery bedroom replay](https://gen-ai-lab-f26.github.io/layout-ai-furniture-fit/ellery-demo.html) shows saved layouts and recorded checks.

## Prototype scope

Start with a prepared, measured room that includes its boundary, doors and swings, and known windows and fixed obstacles. The renter confirms the plan, marks furniture as required or optional, and chooses their priorities.

Function 2 models the room and fixed-size furniture as polygons in millimeters. It searches a finite grid of positions and rotations, including wall-aligned candidates, using a bounded coarse-to-fine search. Missing scale or required geometry prevents a fit claim. The search can miss feasible arrangements.

The geometry checker rejects boundary violations, overlaps, and blocked entry or access zones. A widest-path check uses conservative and optimistic bounds to classify required routes as confirmed, blocked, or unresolved. The project test policy uses 800 mm minimum and 900 mm preferred. The finer route fallback is experimental and outside the current execution path.

Among candidates that pass hard checks, the ranker scores comfort and spare width on the tightest required route. It groups candidates by the main piece’s wall, facing, and position and shows the best-scoring option per family, up to three. The local engine runs deterministically without a model call. DeepSeek is a separate experiment.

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
