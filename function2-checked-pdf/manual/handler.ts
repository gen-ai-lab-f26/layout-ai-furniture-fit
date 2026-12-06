import type {IncomingMessage, ServerResponse} from 'node:http';
import {readJson, sameOriginLoopback} from '../http.ts';
import {evaluateOwnerResponse, runOwnerContract} from '../owner-contract/evaluate.ts';
import {bedroomFixtureReply, bedroomPlan, bedroomSampleFiles} from '../owner-contract/bedroom-fixture.ts';
import {fixturePlan, fixtureReply, sampleFiles, verifiedFixture} from '../owner-contract/fixture.ts';
import {loadOwnerContract} from '../owner-contract/config.ts';
import {manualFields, validateManual} from './input.ts';
import {renderAcceptedPdf} from './render.ts';
import {buildDeepSeekPayload, exchangeOnce, type Transport} from './transport.ts';

const routes = ['/function2/manual', '/function2/manual.js', '/api/function2/manual/sample', '/api/function2/manual/run', '/api/function2/owner-fixture'];
const envelope = (content:string) => ({choices:[{finish_reason:'stop',message:{content}}]});
function mockTransport(scenario: string, bedroom: boolean): Transport {
  return async (_payload, signal) => {
    await new Promise<void>((resolve,reject) => {
      const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, scenario === 'timeout' ? 30_000 : 650);
      const stop = () => {clearTimeout(timer);reject(Error('Provider timed out.'));};
      signal.addEventListener('abort', stop, {once:true});
    });
    if (scenario === 'failure') throw Error('Simulated provider failure.');
    if (scenario === 'malformed') return envelope('{ bad json');
    return envelope(JSON.stringify(scenario === 'zero' ? {candidates:[],issues:[]} : bedroom ? bedroomFixtureReply() : fixtureReply()));
  };
}

export function createManualHandler(cfg: {html:string; script:string; mock?:Transport; timeoutMs?:number}) {
  let running = false;
  return async (req:IncomingMessage,res:ServerResponse,next:()=>void) => {
    const url = req.url?.split('?')[0] ?? '';
    if (!routes.includes(url)) return next();
    const host = req.headers.host;
    const send = (status:number, type:string, data:string) => {
      res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
      res.end(data);
    };
    const json = (status:number,data:unknown) => send(status,'application/json; charset=utf-8',JSON.stringify(data));
    if (!host || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return json(403,{error:'Loopback only.'});
    if (req.method === 'GET') {
      if (url === '/function2/manual') return send(200,'text/html; charset=utf-8',cfg.html);
      if (url === '/function2/manual.js') return send(200,'text/javascript; charset=utf-8',cfg.script);
      if (url === '/api/function2/manual/sample') {
        const bedroom=new URL(req.url!,'http://localhost').searchParams.get('fixture')==='bedroom';
        return json(200,{...(bedroom ? await bedroomSampleFiles() : sampleFiles()),visualType:bedroom ? 'application/pdf' : 'image/png',
          liveAvailable:false});
      }
      return json(405,{error:'Use a same-origin POST.'});
    }
    if (req.method !== 'POST' || (url !== '/api/function2/manual/run' && url !== '/api/function2/owner-fixture')) return json(405,{error:'Method not supported.'});
    if (!sameOriginLoopback(req)) return json(403,{error:'Same-origin loopback request required.'});
    if (running) return json(409,{error:'A Function 2 run is already in progress.'});
    running = true;
    try {
      if (url === '/api/function2/owner-fixture') {
        const data = await readJson(req,256);
        if (JSON.stringify(data) !== '{}') return json(400,{error:'The fixture endpoint accepts only an empty JSON object.'});
        return json(200,await runOwnerContract(verifiedFixture(), async () => JSON.stringify(fixtureReply())));
      }
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      const event = (data:unknown) => { if (!res.destroyed) res.write(JSON.stringify(data)+'\n'); };
      const phase = (name:string) => event({phase:name});
      phase('Validating inputs');
      let submitted, plan;
      try {
        const fields = manualFields.safeParse(await readJson(req,24_000_000));
        if (!fields.success) throw Error(`Check the three upload slots. Invalid or missing field: ${fields.error.issues[0]?.path.join('.') || 'request'}.`);
        submitted = fields.data;
        if (!submitted.sameFrame) throw Error('Confirm the images depict the same plan as the geometry brief, in the stated top-left mm frame.');
        if (submitted.mode !== 'mock') throw Error('This package only runs offline mock scenarios.');
        plan = await validateManual(submitted);
      } catch (error) { event({error:(error as Error).message}); return res.end(); }
      if (res.destroyed) return;
      const config = loadOwnerContract(), payload = buildDeepSeekPayload(plan,config);
      const briefJson = JSON.stringify(plan.brief);
      const bedroom = briefJson === JSON.stringify(bedroomPlan());
      if (!bedroom && briefJson !== JSON.stringify(fixturePlan())) {
        event({error:'The offline provider supports only the two bundled synthetic geometry briefs.'});
        return res.end();
      }
      const transport = cfg.mock ?? mockTransport(submitted.scenario, bedroom);
      phase('Waiting for mock provider');
      let reply;
      try {
        reply = await exchangeOnce(transport,payload,cfg.timeoutMs ?? 2500);
      } catch (error) {
        event({error:(error as Error).message === 'provider_timeout' ? 'Provider timed out. The app made one attempt.' : (error as Error).message});
        return res.end();
      }
      phase('Checking layouts');
      const result = evaluateOwnerResponse(plan.brief,reply,config.library);
      result.diagnostics.unshift({code:'manual_geometry_provenance',detail:'The JSON passed internal schema and geometry checks. The uploaded visuals are user declarations and their hashes establish file identity only.'});
      let pdf: Buffer | null = null;
      if (result.showable.length) {
        phase('Preparing PDF');
        pdf = renderAcceptedPdf(plan.brief,result.showable);
      }
      event({
        result, pdfBase64:pdf?.toString('base64') ?? null,
        provenance:{originalSha256:plan.original.sha256,dimensionedSha256:plan.dimensioned.sha256,
          originalRasterSha256:plan.original.rasterSha256,dimensionedRasterSha256:plan.dimensioned.rasterSha256,
          inputBriefSha256:plan.inputBriefSha256,briefSha256:plan.briefSha256},
        mode:submitted.mode,
      });
      res.end();
    } catch {
      if (res.headersSent) res.end(JSON.stringify({error:'The local Function 2 run failed.'})+'\n');
      else json(400,{error:'The local Function 2 request failed.'});
    } finally { running = false; }
  };
}
