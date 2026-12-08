# Function 2 offline mock

The December 5 Function 2 mock branch uses the existing proposal parser, deterministic mock provider, front-to-rotation mapping, assessment gate, and SVG drawing. It carries the original placement checker and planning-input validator. The CLI supplies the synthetic room from the original mock tests directly at the validated planning-input boundary.

Run with Node.js 22.18 or later:

```sh
cd function2-mock
npm install
npm test
npm run demo
```

The expected demo accepts `fixture-spaced` and rejects `fixture-overlap`. The room and furniture dimensions are authored test data. The checker evaluates one room and within-room access. It withholds candidates for doors whose swing or operating clearance it cannot check. The CLI makes zero model calls.

## Port boundaries

The existing demo runs separately. The offline module omits the private prompt, provider integration, source-file intake, and private fixture catalog. It uses the original source-hash binding and eligibility check on synthetic identifiers. Dependency imports point to the required local modules, using the original authored sample brief and first catalog port. Error constructor syntax was adjusted to run with Node's built-in TypeScript support. No planner rules or checker thresholds were changed.
