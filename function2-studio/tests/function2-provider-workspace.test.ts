import {insideOutline} from '../manual/draft-edits.ts';
import {ProviderWorkspace} from '../ui/provider-workspace.ts';
import {Readable} from 'node:stream';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {expect,test,vi} from 'vitest';
import {createProviderWorkspace} from '../manual/workspace.ts';

import type {ProviderPayload} from '../manual/transport.ts';
import {authoredUpload,authoredProposal} from './provider-workspace-control.ts';

const postTo = (handler: ReturnType<typeof createProviderWorkspace>) => async(command:string,body:unknown)=>{
    let status=0,buf='';
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method:'POST',url:'/api/function2/workspace/'+command,
      headers:{host:'127.0.0.1',origin:'http://127.0.0.1','sec-fetch-site':'same-origin','content-type':'application/json'}}) as unknown as IncomingMessage;
    const res={get headersSent(){return status!==0;},writeHead:(s:number)=>{status=s;},write:(v:string)=>{buf+=v;},
      end:(v='')=>{buf+=v;},destroyed:false} as unknown as ServerResponse;
    await handler(req,res,()=>{throw Error('route missed');});
    return {status,data:buf.trim().split('\n').map(s=>JSON.parse(s)).at(-1)};
  };
test('default exchange checks arbitrary geometry, edits, durable replay and never retries',async()=>{
  const transport=vi.fn(async (p:ProviderPayload)=>{
    expect(JSON.stringify(p.messages)).toContain('QA-WEST');
    expect(p.thinking).toEqual({type:'disabled'});
    expect(p.reasoning_effort).toBeUndefined();
    return {choices:[{finish_reason:'stop',message:{content:authoredProposal()}}]};
  });
  const post=postTo(createProviderWorkspace({enabled:false,transport,thinking:false}));
  const files=authoredUpload(), initial=await post('prepare',files);
  expect(initial.data.condition.timeoutMs).toBe(90_000);
  expect(initial.status).toBe(200); expect(initial.data.origin).toBe('prepared');
  expect(initial.data.routeReview).toMatchObject({source:'input',widthMm:800,routeAvailable:true,
    baseline:[{id:'QA-WEST',reachable:true},{id:'QA-EAST',reachable:true}]});
  expect(initial.data.routeReview.baseline[1].path.length).toBeGreaterThan(1);
  const id=initial.data.id;
  expect((await post('generate',{id,authorize:false})).status).toBe(409);expect(transport).not.toHaveBeenCalled();
  const gen=(await post('generate',{id,authorize:true})).data.result;
  expect(gen.origin).toBe('stub');
  expect(gen.layouts.map((l:{id:string})=>l.id)).toEqual(['checked-use']);
  expect(gen.routeReview.candidates[0].rooms.every((r:{reachable:boolean})=>r.reachable)).toBe(true);
  expect(gen.pdf).toBeTruthy();expect(transport).toHaveBeenCalledTimes(1);
  expect((await post('generate',{id,authorize:true})).status).toBe(409);
  const move={candidateId:'checked-use',itemId:'QA-WEST.sofa.1',dx:90,dy:0};
  const edited=await post('edit',{id,move});
  expect(edited.data.layouts[0].items[0].rect).toEqual([2590,0,4090,900]);
  expect((await post('edit',{id,move:{...move,dx:-2000}})).status).toBe(422);
  expect((await post('edit',{id,move:{...move,dx:0,dy:20}})).status).toBe(422);
  const saved=await post('save',{id,selection:{roomId:'QA-WEST',candidateId:'checked-use'}});
  expect(saved.data.history).toEqual([move]);
  const reopened=await post('reopen',saved.data);
  expect(reopened.data.origin).toBe('reopened');
  expect(reopened.data.layouts).toEqual(edited.data.layouts);
  expect((await post('reopen',{...saved.data,replySha256:'wrong'})).status).toBe(422);
  expect(transport).toHaveBeenCalledTimes(1);
});

test('thinking waits beyond 26 minutes, then enforces its deadline without retry',async()=>{
  let notifyStarted!:()=>void;
  const started=new Promise<void>(resolve=>{notifyStarted=resolve;});
  let signal:AbortSignal|undefined;
  const transport=vi.fn((payload:ProviderPayload,abort:AbortSignal)=>{
    expect(payload.thinking).toEqual({type:'enabled'});
    expect(payload.reasoning_effort).toBe('high');
    signal=abort;
    notifyStarted();
    return new Promise(()=>{});
  });
  const post=postTo(createProviderWorkspace({enabled:false,transport,thinking:true}));
  const {data:{id,condition}}=await post('prepare',authoredUpload());
  expect(condition.timeoutMs).toBe(35*60_000);
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval']});
  try {
    const run=post('generate',{id,authorize:true});
    await started;
    await vi.advanceTimersByTimeAsync(26*60_000);
    expect(signal?.aborted).toBe(false);
    expect((await post('generate',{id,authorize:true})).status).toBe(409);
    await vi.advanceTimersByTimeAsync(9*60_000);
    expect(signal?.aborted).toBe(true);
    expect((await run).data.error).toMatch(/deadline elapsed/);
    expect((await post('generate',{id,authorize:true})).status).toBe(409);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {vi.useRealTimers();}
});


test('matched High 128K requires a Low archive and explicit authorization',async()=>{
  const files=authoredUpload();
  const response=()=>({choices:[{finish_reason:'stop',message:{content:authoredProposal()}}]});
  const low=postTo(createProviderWorkspace({enabled:false,thinking:'low',transport:async()=>response()}));
  const prepared=await low('prepare',files);
  const selection={roomId:'QA-WEST',candidateId:null};
  await low('generate',{id:prepared.data.id,authorize:true});
  const archive=(await low('save',{id:prepared.data.id,selection})).data;

  const transport=vi.fn(async (payload:ProviderPayload)=>{
    expect(payload.thinking.type).toBe('enabled');
    expect(payload.reasoning_effort).toBe('high');
    expect(payload.max_tokens).toBe(128_000);
    return response();
  });
  const high=postTo(createProviderWorkspace({enabled:false,thinking:'high-128k',transport}));
  const direct=await high('prepare',files);
  expect((await high('generate',{id:direct.data.id,authorize:true})).status).toBe(409);
  expect((await high('replay-inputs',archive)).status).toBe(422);
  const baseline={...archive,origin:'deepseek'};
  expect((await high('replay-inputs',{...baseline,run:{...baseline.run,maxTokens:65_000}})).status).toBe(422);
  const replay=await high('replay-inputs',baseline);
  expect(replay.data).toMatchObject({matchedReplay:true,condition:{reasoningEffort:'high',maxTokens:128_000,timeoutMs:2_100_000}});
  expect((await high('generate',{id:replay.data.id,authorize:false})).status).toBe(409);
  expect(transport).not.toHaveBeenCalled();
  expect((await high('generate',{id:replay.data.id,authorize:true})).data.result.recordedRun.maxTokens).toBe(128_000);
  expect((await high('generate',{id:replay.data.id,authorize:true})).status).toBe(409);
  expect(transport).toHaveBeenCalledTimes(1);
});


test('fictional preview allows fresh sessions after failure, with no reuse of the spent session',async()=>{
  const files=authoredUpload();
  const transport=vi.fn().mockRejectedValueOnce(new Error('injected failure'))
    .mockResolvedValue({choices:[{finish_reason:'stop',message:{content:authoredProposal()}}]});
  const post=postTo(createProviderWorkspace({enabled:false,transport,repeatFictionalSessions:true,thinking:false}));
  const first=(await post('prepare',files)).data;
  expect(first.fictionalPreview).toBe(true);
  expect((await post('generate',{id:first.id,authorize:false})).status).toBe(409);
  expect(transport).not.toHaveBeenCalled();
  expect((await post('generate',{id:first.id,authorize:true})).data.error).toBeTruthy();
  expect((await post('generate',{id:first.id,authorize:true})).status).toBe(409);
  const fresh=(await post('prepare',files)).data;
  expect((await post('generate',{id:fresh.id,authorize:true})).data.result.attempted).toBe(true);
  expect((await post('generate',{id:fresh.id,authorize:true})).status).toBe(409);
  const unsupported=(await post('prepare',{...files,brief:'{}'})).data;
  expect((await post('generate',{id:unsupported.id,authorize:true})).status).toBe(422);
  expect(transport).toHaveBeenCalledTimes(2);
});

test.each([false,true])('packet guard stays in force outside the keyless preview (live enabled: %s)',async(enabled)=>{
  const transport=vi.fn(async()=>({choices:[{finish_reason:'stop',message:{content:authoredProposal()}}]}));
  const post=postTo(createProviderWorkspace({enabled,transport,repeatFictionalSessions:enabled,thinking:false}));
  const files=authoredUpload();
  const first=(await post('prepare',files)).data;
  expect(first.fictionalPreview).toBe(false);
  await post('generate',{id:first.id,authorize:true});
  const second=(await post('prepare',files)).data;
  expect((await post('generate',{id:second.id,authorize:true})).data.error).toMatch(/packet already used/);
  expect(transport).toHaveBeenCalledTimes(1);
});

test('sampled curved outlines render without enabling generation',async()=>{
  const transport=vi.fn();
  const post=postTo(createProviderWorkspace({enabled:false,transport,thinking:false}));
  const files=authoredUpload();
  const brief=JSON.stringify({schema:'layoutai.room-outline-preview/v1',origin:'outer_top_left',unit:'mm',rooms:[
    {id:'curved',label:'Curved room',outline:[[0,0],[2500,0],[3000,100],[3300,400],[3400,850],[3400,2400],[0,2400]]}
  ]});
  const prepared=await post('prepare',{...files,brief});
  expect(prepared.status).toBe(200);
  expect(prepared.data.brief.rooms[0]).toMatchObject({id:'curved',displayOnly:true,usable:false,usable_rects:[]});
  expect(prepared.data.brief.rooms[0].outline).toHaveLength(7);
  expect(prepared.data.layouts).toEqual([]);
  expect(prepared.data.pdf).toBeNull();
  const workspace = new ProviderWorkspace(prepared.data, ()=>{}, ()=>{}, ()=>{});
  const overview=workspace.render();
  expect(overview).toContain('<polygon points="0,0 2500,0 3000,100');
  expect(overview).toContain('Curved room');
  expect(overview).not.toContain('data-provider="generate"');
  expect((await post('generate',{id:prepared.data.id,authorize:true})).status).toBe(422);
  expect(transport).not.toHaveBeenCalled();
  const pixelBrief=JSON.stringify({coordinate_system:'px = pixel on original 1035x800 image (origin top-left, y down).',
    scale:{px_per_in:1},room_boundaries_px:{'Living / dining':[[5,5],[50,5],[60,10],[65,20],[5,20]]}});
  const legacy=await post('prepare',{...files,brief:pixelBrief});
  expect(legacy.status).toBe(200);
  expect(legacy.data.brief.rooms[0]).toMatchObject({id:'LD',outline:[[127,127],[1270,127],[1524,254],[1651,508],[127,508]]});
});

test('outline drop guard allows interior and boundary contact, not notches or curves',()=>{
  const shape:[number,number][]=[[0,0],[1200,0],[1200,350],[1800,350],[1800,0],[2500,0],[3300,800],[3300,2400],[0,2400]];
  expect(insideOutline([300,500,1100,800],shape)).toBe(true);
  expect(insideOutline([0,0,1200,350],shape)).toBe(true);
  // All four corners inside, but the cutout crosses the top of the piece.
  expect(insideOutline([1000,100,2000,800],shape)).toBe(false);
  expect(insideOutline([2800,200,3200,1000],shape)).toBe(false);
});

test('drawable legacy reference remains eligible for an authorized proposal without certifying fit',async()=>{
  const files=authoredUpload();
  files.brief=JSON.stringify({
    coordinate_system:'px = pixel on original 100x100 image (origin top-left, y down).',
    scale:{px_per_in:1},room_boundaries_px:{Bedroom:[[0,0],[100,0],[100,100],[0,100]]},
  });
  const transport=vi.fn(async (p:ProviderPayload)=>{
    expect(JSON.stringify(p.messages)).toContain('room_boundaries_px');
    return {choices:[{finish_reason:'stop',message:{content:authoredProposal()}}]};
  });
  const post=postTo(createProviderWorkspace({enabled:false,transport}));
  const prepared=await post('prepare',files);
  expect(prepared.data).toMatchObject({generationBlocked:false,approximate:true,brief:{rooms:[{displayOnly:true}]}});
  const {id}=prepared.data;
  expect((await post('generate',{id,authorize:false})).status).toBe(409);
  expect(transport).not.toHaveBeenCalled();
  const generated=(await post('generate',{id,authorize:true})).data.result;
  expect(transport).toHaveBeenCalledTimes(1);
  expect(generated.approximate).toBe(true);
  expect(generated.layouts).toEqual([]);
});
