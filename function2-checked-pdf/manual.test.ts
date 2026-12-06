import assert from 'node:assert/strict';
import {once} from 'node:events';
import {test} from 'node:test';
import {createLocalServer} from './server.ts';

test('three-file mock uploads produce checked PDFs and withhold rejected layouts', async t => {
  const server = createLocalServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  for (const fixture of ['living', 'bedroom']) {
    const sample = await (await fetch(base + '/api/function2/manual/sample?fixture=' + fixture)).json();
    const json = (body: unknown) => fetch(base + '/api/function2/manual/run', {
      method: 'POST',
      headers: {origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'},
      body: JSON.stringify(body),
    });
    const response = await json({
      original: sample.original,
      dimensioned: sample.dimensioned,
      brief: sample.brief, sameFrame: true, mode: 'mock', authorizeLive: false, scenario: 'success',
    });
    assert.equal(response.status, 200);
    const events = (await response.text()).trim().split('\n').map(row => JSON.parse(row));
    assert.ok(events.some(row => row.phase === 'Waiting for mock provider'), JSON.stringify(events));
    const final = events.at(-1);
    assert.ok(final.result, JSON.stringify(final));
    const ids = fixture === 'bedroom' ? ['bedroom-pass', 'bedroom-blocked'] : ['geometry-pass', 'door-blocked'];
    assert.deepEqual(final.result.showable.map((layout: {id: string}) => layout.id), [ids[0]], JSON.stringify(final.result.diagnostics));
    assert.ok(final.result.diagnostics.some((row: {candidateId: string}) => row.candidateId === ids[1]));
    assert.equal(Buffer.from(final.pdfBase64, 'base64').subarray(0, 5).toString(), '%PDF-');
    assert.equal(final.mode, 'mock');
  }
});
