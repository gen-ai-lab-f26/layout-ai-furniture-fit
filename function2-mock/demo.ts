import {evaluateProposals, mockPropose} from './proposals.ts';
import {prepare} from './synthetic.ts';

const result = await evaluateProposals(prepare(), mockPropose);
console.log(JSON.stringify({
  accepted: result.accepted.map(({id}) => id),
  rejected: result.diagnostics,
}, null, 2));
