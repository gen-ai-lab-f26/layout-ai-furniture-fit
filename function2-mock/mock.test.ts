import assert from 'node:assert/strict';
import {test} from 'node:test';
import {evaluateProposals, mockPropose} from './proposals.ts';
import {prepare, room} from './synthetic.ts';

test('one offline mock call yields a checked layout and rejects the overlapping proposal', async () => {
  let calls = 0;
  const result = await evaluateProposals(prepare(), async input => {
    calls++;
    return mockPropose(input);
  });
  assert.equal(calls, 1);
  assert.deepEqual(result.accepted.map(({id}) => id), ['fixture-spaced']);
  assert.match(result.accepted[0]!.svg, /<svg/);
  assert.deepEqual(result.diagnostics.map(({id, code}) => ({id, code})),
    [{id: 'fixture-overlap', code: 'engine_rejected'}]);
});

test('withholds a door whose operating clearance cannot be checked', async () => {
  const result = await evaluateProposals(prepare({
    ...room,
    openings: room.openings.map(opening => ({...opening, kind: 'door'})),
  }), mockPropose);
  assert.deepEqual(result.accepted, []);
  assert.deepEqual(result.diagnostics.map(({code}) => code),
    ['unsupported_door_clearance', 'unsupported_door_clearance']);
});
