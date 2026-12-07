import {randomUUID} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {z} from 'zod';
import {readJson,sameOriginLoopback} from '../http.ts';
import {checkAccess} from '../owner-contract/access.ts';
import {digest,loadOwnerContract} from '../owner-contract/config.ts';
import {evaluateOwnerResponse,ownerResponseSchema} from '../owner-contract/evaluate.ts';
import {applyDraftMove,draftMoveSchema} from './draft-edits.ts';
import {outlinePreviewOnly,projectDraftGeometry} from './draft-geometry.ts';
import {LegacyPreflightBlocked} from './legacy-preflight.ts';
import {manualFields,parseManualBrief,readManualSources} from './input.ts';
import {briefRouteReview,uploadedRouteReview} from './route-review.ts';
import {renderAcceptedPdf} from './render.ts';
import {authoredUpload} from './fictional-control.ts';
import {runProviderAttempt} from './attempt.ts';
import {buildDeepSeekPayload,DEEPSEEK_MODEL,generationCondition,liveTransport,type ThinkingMode,type Transport} from './transport.ts';

const fileSchema=manualFields.pick({original:true,dimensioned:true,brief:true,sameFrame:true});
const moveSchema=z.object({candidateId:z.string().max(100),itemId:z.string().max(100),
  dx:z.number().finite().min(-10_000).max(10_000),dy:z.number().finite().min(-10_000).max(10_000)}).strict();
const archiveSchema=z.object({
  schema:z.literal('layoutai.function2-provider-project/v1'),files:fileSchema,
  reply:z.string().max(256_000),replySha256:z.string(),briefSha256:z.string(),sourceSha256:z.string(),dimensionedSha256:z.string(),
  origin:z.enum(['deepseek','stub']),model:z.literal(DEEPSEEK_MODEL),promptSha256:z.string(),librarySha256:z.string(),
  run:z.object({
    thinking:z.boolean(),reasoningEffort:z.enum(['low','high']).nullable(),maxTokens:z.number().int().positive().optional(),
    timeoutMs:z.number().int().positive(),startedAt:z.string(),elapsedMs:z.number().nonnegative(),
  }).strict().optional(),
  draftMoves:z.array(draftMoveSchema).max(40).optional(),draftCandidate:z.number().int().min(0).max(149).optional(),
  history:z.array(moveSchema).max(40),selection:z.object({roomId:z.string().max(100),candidateId:z.string().max(100).nullable()}).strict(),
}).strict();
type Archive=z.infer<typeof archiveSchema>;
type Move=z.infer<typeof moveSchema>;
type Sources=Awaited<ReturnType<typeof readManualSources>>;
type Plan=Sources & {brief: ReturnType<typeof parseManualBrief>|null; briefSha256:string; feedback:string[]; routeReview?:ReturnType<typeof localRouteReview>|ReturnType<typeof briefRouteReview>};
type Config=ReturnType<typeof loadOwnerContract>;
type OwnerReply=z.infer<typeof ownerResponseSchema>;
type Session={plan:Plan;files:z.infer<typeof fileSchema>;archive?:Archive; draftReply?:string; reply?:OwnerReply; reopened?:boolean; matchedReplay?:boolean; locked?:boolean};
const route='/api/function2/workspace/';
const bad=(res:ServerResponse,status:number,error:string)=>send(res,status,{error});
function send(res:ServerResponse,status:number,data:unknown) {
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
}
// Explicit export/view-only packets are incomplete by contract. Legacy
// reference JSON can still be sent with both visuals for unverified proposals.
const generationBlocked=(plan:Plan)=>!plan.brief&&typeof plan.json==='object'&&plan.json!==null&&
  (plan.json as Record<string,unknown>).schema==='layoutai.room-outline-preview/v1';
const origins=(s:Session)=>s.archive ? (s.reopened?'reopened':s.archive.origin) : 'prepared';

function decodeReply(raw:string): OwnerReply|undefined {
  try {
    const parsed=ownerResponseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch { return undefined; }
}
function validRoom(plan:Plan,id:string) {
  const rooms=plan.brief?.rooms??projectDraftGeometry(plan.json).rooms;
  return rooms.some(r=>r.id===id) || (id===''&&(!rooms.length||outlinePreviewOnly(plan.json)));
}
function checked(plan:Plan,reply:OwnerReply,config:Config) {
  if(!plan.brief) return {showable:[],diagnostics:[]};
  return evaluateOwnerResponse(plan.brief,JSON.stringify(reply),config.library);
}
function edit(s:Session,move:Move,config:Config) {
  if(!s.plan.brief || !s.reply || !s.archive || s.archive.history.length>=40) throw Error('Select a checked layout with room in its edit history.');
  if (!checked(s.plan,s.reply,config).showable.some(c=>c.id===move.candidateId)) throw Error('Only checked layouts can be edited.');
  const next=structuredClone(s.reply), c=next.candidates.find(c=>c.id===move.candidateId), item=c?.items.find(i=>i.id===move.itemId);
  if(!item || item.anchor.type==='mounted_on') throw Error('The selected item has no movable floor footprint.');
  const a=item.anchor;
  if (a.type==='wall') {
    const wall=s.plan.brief.rooms.find(r=>r.id===item.room_id)?.walls.find(w=>w.id===a.wall_id);
    if(!wall) throw Error('The wall anchor could not be resolved.');
    const vertical=wall.line[0][0]===wall.line[1][0];
    if (vertical ? move.dx!==0 : move.dy!==0) throw Error('This item can move along its wall only.');
    a.offset_mm+=vertical?move.dy:move.dx;
  } else {
    a.x0+=move.dx;a.x1+=move.dx;a.y0+=move.dy;a.y1+=move.dy;
  }
  const fresh=checked(s.plan,next,config);
  if (!fresh.showable.some(l=>l.id===move.candidateId))
    throw Error(fresh.diagnostics.find(d=>d.candidateId===move.candidateId)?.detail??'The new position failed the plan checks.');
  // Do not commit a move that changes showability of any other alternative.
  const before=checked(s.plan,s.reply,config).showable;
  if(before.some(l=>l.id!==move.candidateId&&!fresh.showable.some(c=>c.id===l.id)))
    throw Error('That move would duplicate another accepted option.');
  s.reply=next;s.archive.history.push(move);
}
function provenance(s:Session,config:Config) {
  return {briefSha256:s.plan.briefSha256,sourceSha256:s.plan.original.sha256,dimensionedSha256:s.plan.dimensioned.sha256,
    model:DEEPSEEK_MODEL as typeof DEEPSEEK_MODEL,promptSha256:config.promptSha256,librarySha256:config.librarySha256};
}
function view(s:Session,config:Config) {
  let result: ReturnType<typeof checked>|undefined, pdf: Buffer|null=null;
  const feedback=s.plan.feedback.map(detail=>({detail}));
  try {
    result=s.reply ? checked(s.plan,s.reply,config) : undefined;
    if(s.plan.brief && result?.showable.length)
      pdf=renderAcceptedPdf(s.plan.brief,result.showable,s.reopened?'Saved result · geometry rechecked':s.archive?.origin==='stub'?'Injected test response':'Checked DeepSeek result');
  } catch {
    feedback.push({detail:'The independent checks or checked PDF could not be completed. The provider response is available below.'});
  }
  const axes=Object.fromEntries(result?.showable.map(c=>[c.id,Object.fromEntries(
    (s.reply?.candidates.find(p=>p.id===c.id)?.items??[]).map(i=>{
      if(i.anchor.type==='mounted_on') return [i.id,'fixed'];
      if(i.anchor.type==='rect') return [i.id,'both'];
      const a=i.anchor,w=s.plan.brief?.rooms.find(r=>r.id===i.room_id)?.walls.find(w=>w.id===a.wall_id);
      return [i.id,w&&w.line[0][0]===w.line[1][0]?'y':'x'];
    }))])??[]);
  const brief=s.plan.brief??projectDraftGeometry(s.plan.json);
  const routeReview=s.plan.routeReview?.assess(s.draftReply??(s.reply&&s.archive?.history.length?JSON.stringify(s.reply):s.archive?.reply),brief.rooms);
  return {brief,routeReview,generationBlocked:generationBlocked(s.plan),approximate:!s.plan.brief, rawReply:s.archive?.reply,origin:origins(s),recordedOrigin:s.archive?.origin,
    recordedRun:s.archive?.run,draftReply:s.draftReply,draftMoves:s.archive?.draftMoves?.length??0,draftCandidate:s.archive?.draftCandidate,original:s.plan.original,dimensioned:s.plan.dimensioned,
    layouts:result?.showable??[],diagnostics:[...feedback, ...(s.archive&&!s.reply?[{detail:'The response does not match the checked layout format. The original response is preserved.'}]:[]), ...(result?.diagnostics??[])],attempted:!!s.archive,axes,
    pdf:pdf?.toString('base64')??null,selection:s.archive?.selection,edits:s.archive?.history.length??0};
}

export function createProviderWorkspace(cfg:{enabled:boolean; hasKey?:()=>boolean; transport?:Transport;timeoutMs?:number;thinking?:ThinkingMode;repeatFictionalSessions?:boolean}) {
  const configured=process.env.LAYOUTAI_F2_WORKSPACE_THINKING;
  const mode=cfg.thinking??(configured==='low'||configured==='high-128k'?configured:configured==='1');
  const generation=generationCondition(mode);
  const {thinking}=generation;
  const timeoutMs=cfg.timeoutMs??(thinking?35*60_000:90_000);
  const condition={...generation,timeoutMs};
  // Only the keyless, explicitly injected studio preview gets a session-scoped attempt.
  const repeatable=cfg.repeatFictionalSessions===true&&cfg.transport&&!cfg.enabled?authoredUpload():null;
  const sessions=new Map<string,Session>(), spent=new Set<string>();
  const put=(s:Session)=>{
    if(sessions.size>=4) {
      const evict=[...sessions].find(([,v])=>!v.locked);
      if(!evict) throw Error('Another plan is still running.');
      sessions.delete(evict[0]);
    }
    const id=randomUUID();sessions.set(id,s);return id;
  };
  return async (req:IncomingMessage,res:ServerResponse,next:()=>void)=>{
    const path=req.url?.split('?')[0]??'';
    if(!path.startsWith(route)) return next();
    const command=path.slice(route.length);
    const ready=cfg.enabled && (cfg.hasKey?.()??false);
    const capability=cfg.transport?'stub':ready?'deepseek':'disabled';
    if(req.method==='GET'&&/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host??'')){
      if(command==='status')return send(res,200,{service:'layoutai-function2-workspace',mode:capability,pid:process.pid,proposalFirst:true,circulationVersion:2,condition});
      if(command==='control')return send(res,200,authoredUpload());
    }
    if(req.method!=='POST'||!sameOriginLoopback(req)) return bad(res,403,'Use the local Function 2 workspace.');
    let s:Session|undefined, ownLock=false, heartbeat:ReturnType<typeof setInterval>|undefined;
    try {
      const body=await readJson(req,26_000_000);
      const config=loadOwnerContract();
      if(command==='prepare'||command==='reopen'||command==='replay-inputs') {
        const replay=command==='replay-inputs';
        const saved=command==='prepare'?null:archiveSchema.parse(body);
        if(replay&&mode==='high-128k'&&(saved?.origin!=='deepseek'||saved.run?.thinking!==true||
          saved.run.reasoningEffort!=='low'||saved.run.maxTokens!==128_000||saved.run.timeoutMs!==timeoutMs))
          throw Error('Open the matched DeepSeek Low 128K archive before preparing a High 128K replay.');
        if(replay&&mode!=='high-128k'&&(!thinking||!saved||saved.run?.thinking))
          throw Error('Choose a prior thinking-off archive on a thinking-enabled server.');
        const files=saved?.files??fileSchema.parse(body);
        if(!files.sameFrame) throw Error('Confirm that both views and the geometry describe the same measured frame.');
        const sources=await readManualSources(files);
        const plan:Plan={...sources,brief:null,briefSha256:digest(files.brief),feedback:[]};
        try {
          const brief=parseManualBrief(files.brief);
          if(brief.thresholds?.some(t=>![sources.original.sha256,sources.dimensioned.sha256].includes(t.source.sha256)))
            throw Error('A threshold source hash does not match either uploaded visual source.');
          plan.routeReview=briefRouteReview(brief);
          // Preserve the canonical digest for previously saved v1 projects.
          plan.briefSha256=digest(JSON.stringify(brief));
          const noFurniture=checkAccess(brief,[]);
          if(noFurniture.length) throw Error(noFurniture.map(d=>d.detail).join(' '));
          for(const room of brief.rooms) {
            const mapping=Object.hasOwn(config.library.room_types,room.type)?config.library.room_types[room.type]:undefined;
            if(!room.usable||mapping===null)continue;
            if(!mapping||!['bedroom','living'].includes(mapping[0])) throw Error(`${room.id}: unsupported verification profile.`);
            if(room.walls.some(w=>w.windows.length||w.no_tall.length)||room.obstacles.some(o=>o.kind==='window_strip'))
              throw Error(`${room.id}: window evidence is outside the supported placement scope.`);
          }
          plan.brief=brief;
        } catch(error) {
          plan.feedback.push(error instanceof LegacyPreflightBlocked
            ? 'Fit checks are unavailable for the legacy geometry. ' + error.receipt.findings.filter(f=>f.code==='entry_geometry_missing').map(f=>f.detail).join(' ')
            : `Fit feedback unavailable: ${(error as Error).message}`);
        }
        if(!plan.routeReview&&outlinePreviewOnly(sources.json)){
          const identity={originalSha256:sources.original.sha256,dimensionedSha256:sources.dimensioned.sha256,briefSha256:plan.briefSha256};
          plan.routeReview=uploadedRouteReview(sources.json,identity);
        }
        if(saved) {
          if(saved.replySha256!==digest(saved.reply) || Object.entries(provenance({files,plan},config)).some(([key,value])=>saved[key as keyof Archive]!==value))
            throw Error('The saved plan, response, prompt, or catalog no longer matches its recorded identity.');
        }
        if(saved&&!replay){
          const history=saved.history.slice(), reply=decodeReply(saved.reply);
          s={plan,files,archive:{...saved,history:[]},reply,reopened:true};
          for(const move of history) edit(s,move,config);
          for(const move of saved.draftMoves??[])s.draftReply=applyDraftMove(s.draftReply??saved.reply,plan.json,move,plan.brief);
          const selected=saved.selection;
          if(!validRoom(plan,selected.roomId) ||
            (selected.candidateId&&(!s.reply||!checked(plan,s.reply,config).showable.some(c=>c.id===selected.candidateId))))
            throw Error('The saved room or selected layout no longer passes validation.');
        } else s={plan,files,matchedReplay:replay&&mode==='high-128k'};
        return send(res,200,{id:put(s),...view(s,config),capability,condition,matchedReplay:s.matchedReplay,fictionalPreview:!!repeatable});
      }
      s=sessions.get(body?.id);
      if(!s) return bad(res,404,'This plan session expired. Reopen the saved project or add the three files again.');
      if(s.locked) return bad(res,409,'A request is already running for this plan.');
      if(command==='generate') {
        if(generationBlocked(s.plan)) return bad(res,422,'Sampled room outlines are for viewing only.');
        if(mode==='high-128k'&&!s.matchedReplay) return bad(res,409,'Prepare a replay from the matched DeepSeek Low 128K archive first.');
        if(!ready && !cfg.transport) return bad(res,409,'DeepSeek is disabled on this server.');
        if(body.authorize!==true) return bad(res,409,'Authorize this generation before sending it.');
        if(repeatable&&(s.files.original!==repeatable.original||s.files.dimensioned!==repeatable.dimensioned||
          s.files.brief.trim()!==repeatable.brief))
          return bad(res,422,'This keyless preview generates only for the fictional test plan. Open a fresh fictional plan to try it.');
        const key=repeatable?`fictional:${body.id}`:digest(JSON.stringify(provenance(s,config)));
        if(s.archive||spent.has(key)) return bad(res,409,repeatable
          ?'This fictional session already used its attempt. Open a fresh fictional plan and authorize a new test.'
          :'This packet already used its generation attempt. Reopen its saved result if available.');
        if(spent.size>=64) return bad(res,409,'This local process has reached its 64-attempt limit. Ask the preview operator to restart it.');
        s.locked=true;ownLock=true;spent.add(key);
        res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
        const event=(data:unknown)=>{if(!res.destroyed)res.write(JSON.stringify(data)+'\n');};
        event({phase:cfg.transport?'Waiting for test transport…':'Waiting for DeepSeek…'});
        if(thinking)heartbeat=setInterval(()=>event({keepalive:true}),15_000);
        const origin=cfg.transport?'stub':'deepseek';
        const attempt=await runProviderAttempt(cfg.transport??liveTransport(),
          buildDeepSeekPayload({...s.plan,brief:s.plan.json},config,s.files.brief,mode),timeoutMs,origin);
        event({receipt:attempt.receipt});
        const raw=attempt.content;
        if(raw===undefined){event({error:attempt.message});return res.end();}
        event({phase:'Preparing proposals and fit feedback…'});
        s.archive={schema:'layoutai.function2-provider-project/v1',files:s.files,...provenance(s,config),
          origin,run:{...condition,startedAt:attempt.receipt.startedAt,elapsedMs:attempt.receipt.elapsedMs},reply:raw,replySha256:digest(raw),history:[],
          selection:{roomId:s.plan.brief?.rooms[0]?.id??projectDraftGeometry(s.plan.json).rooms[0]?.id??'',candidateId:null}};
        s.reply=decodeReply(raw);
        event({result:view(s,config)});return res.end();
      }
      if((command==='draft-move'||command==='draft-undo')&&s.archive){
        const history=s.archive.draftMoves??[];
        if(command==='draft-move'){
          if(history.length>=40)throw Error('This project has reached its draft edit limit.');
          const move={...draftMoveSchema.parse(body.move),free:true as const};
          s.draftReply=applyDraftMove(s.draftReply??s.archive.reply,s.plan.json,move,s.plan.brief);
          s.archive.draftMoves=[...history,move];
          s.archive.draftCandidate=move.candidate;
        }else{
          const last=history.at(-1);
          if(!last)throw Error('There is no draft move to undo.');
          const remaining=history.slice(0,-1);
          s.draftReply=remaining.reduce((reply,move)=>applyDraftMove(reply,s!.plan.json,move,s!.plan.brief),s.archive.reply);
          s.archive.draftMoves=remaining;
          s.archive.draftCandidate=last.candidate;
        }
        return send(res,200,view(s,config));
      }
      if(command==='edit') {
        edit(s,moveSchema.parse(body.move),config);return send(res,200,view(s,config));
      }
      if(command==='save' && s.archive) {
        const {roomId,candidateId}=archiveSchema.shape.selection.parse(body.selection);
        if(!validRoom(s.plan,roomId) ||
          (candidateId&&(!s.reply||!checked(s.plan,s.reply,config).showable.some(c=>c.id===candidateId))))
          throw Error('Select a room and checked layout before saving.');
        const draftCandidate=body.draftCandidate===undefined?s.archive.draftCandidate:
          z.number().int().min(0).max(149).parse(body.draftCandidate);
        return send(res,200,{...s.archive,draftCandidate,selection:{roomId,candidateId}});
      }
      return bad(res,400,'The requested action is unavailable.');
    } catch(error) {
      const invalid=error instanceof SyntaxError || error instanceof z.ZodError;
      const detail=invalid?'Invalid JSON or unsupported packet format.':(error as Error).message;
      const message=detail==='provider_timeout'?'The provider timed out. No automatic retry was made.':detail;
      if(res.headersSent) return res.end(JSON.stringify({error:message})+'\n');
      if(error instanceof LegacyPreflightBlocked)
        return send(res,422,{error:message,preflight:error.receipt});
      return bad(res,422,message);
    } finally {clearInterval(heartbeat);if(s&&ownLock)s.locked=false;}
  };
}
