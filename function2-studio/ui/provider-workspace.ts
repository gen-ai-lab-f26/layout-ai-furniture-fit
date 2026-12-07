import {esc} from './escape.ts';
import {providerWorkspaceRequest} from './deepseek-review.ts';
import {readDrafts} from './provider-drafts.ts';
import {DragSession,svgMapper,type Pt} from './drag.ts';

type Rect=[number,number,number,number];
type Room={outline?:[number,number][];label?:string;displayOnly?:boolean;boundingBox?:boolean;id:string;type:string;usable:boolean;usable_rects:Rect[];walls:{id:string;face:string;line:[[number,number],[number,number]]}[];
  doors:{line:[[number,number],[number,number]]}[];open_edges:[[number,number],[number,number]][];obstacles:{rect:Rect}[]};
type Item={id:string;roomId:string;class:string;variant:string;rect:Rect|null;envelope?:boolean;dragAxis?:'x'|'y'|'both'};
type Layout={id:string;summary:string;tradeoffs:string;items:Item[]};
type Threshold={rect:Rect;solids:{rect:Rect}[]};
type Condition={thinking:boolean; reasoningEffort:'high'|'low'|null; timeoutMs:number; maxTokens?:number};
type ReferenceOpening={id:string;label:string;line:[[number,number],[number,number]]};
type RouteRoom={id:string;reachable:boolean;path:[number,number][]};
type RouteResult={rooms:RouteRoom[];swingHits:{doorId:string;itemId:string}[];complete:boolean};
type RouteReview={source:'input'|'estimated';routeAvailable:boolean;unknownSwingIds:string[];widthMm:number;hall:[number,number][];swings:{id:string;points:[number,number][]}[];baseline:RouteRoom[];candidates:RouteResult[]};
type View={generationBlocked?:boolean;routeReview?:RouteReview;brief:{rooms:Room[];thresholds?:Threshold[];previewOpenings?:ReferenceOpening[]};original:{base64:string;mediaType:string};dimensioned:{base64:string;mediaType:string};
  origin:'prepared'|'stub'|'deepseek'|'reopened';recordedOrigin?:'stub'|'deepseek';layouts:Layout[];pdf:string|null;
  axes:Record<string,Record<string,'x'|'y'|'both'|'fixed'>>;diagnostics:{detail:string}[];attempted:boolean;
  rawReply?:string;draftReply?:string;draftMoves?:number;draftCandidate?:number;approximate?:boolean;recordedRun?:Condition & {startedAt:string;elapsedMs:number};
  selection?:{roomId:string;candidateId:string|null};edits:number};
type Opened=View & {id:string;fictionalPreview?:boolean;matchedReplay?:boolean;condition?:Condition;capability:'stub'|'deepseek'|'disabled'};
type Page='overview'|'choices'|'editor'|'pdf'|'drafts'|'draft-editor'|'running';
const name=(s:string)=>s.replaceAll('_',' ').replace(/^./,x=>x.toUpperCase());
const roomTitle=(r:Room)=>r.label??name(r.type);
const btn=(label:string,act:string,other='',primary=false)=>`<button class="pk-button${primary?' pk-primary':''}" data-provider="${act}" ${other}>${label}</button>`;
const box=(r:Rect)=>`x="${r[0]}" y="${r[1]}" width="${r[2]-r[0]}" height="${r[3]-r[1]}"`;
const edge=([[a,b],[c,d]]:[[number,number],[number,number]])=>`x1="${a}" y1="${b}" x2="${c}" y2="${d}"`;
function renderPlan(rooms:Room[],items:Item[],interactive:boolean,selected:string|null,chooseRooms=false,thresholds:Threshold[]=[],draft=false,openings:ReferenceOpening[]=[],review?:RouteReview,paths?:RouteRoom[]) {
  const coords=(points:[number,number][])=>points.map(p=>p.join(',')).join(' ');
  const floor=rooms.flatMap(r=>[...r.usable_rects,...(r.outline??[]).map(([x,y]):Rect=>[x,y,x,y])]);
  const all=floor.length?[...floor,...openings.flatMap(o=>o.line.map(([x,y]):Rect=>[x,y,x,y]))]:items.flatMap(i=>i.rect?[i.rect]:[]);
  if(!all.length)return '<p>No drawable coordinates are available.</p>';
  const x=Math.min(...all.map(r=>r[0])),y=Math.min(...all.map(r=>r[1])),w=Math.max(...all.map(r=>r[2]))-x,h=Math.max(...all.map(r=>r[3]))-y;
  const pad=Math.max(w,h)*.055, line=pad*.13, font=pad*.43;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x-pad} ${y-pad} ${w+2*pad} ${h+2*pad}" role="img" aria-label="Layout plan">
    ${thresholds.map(t=>`<rect ${box(t.rect)} fill="#d8e9ed"/>${t.solids.map(s=>`<rect ${box(s.rect)} fill="#aabac2"/>`).join('')}`).join('')}
    ${review?`<polygon points="${coords(review.hall)}" fill="#d4f1e9" stroke="#228478" stroke-width="${line/2}"/>`:''}
    ${rooms.map(room=>`<g ${chooseRooms?` role="button" tabindex="0" aria-label="Explore ${esc(roomTitle(room))}" data-provider="room" data-room="${esc(room.id)}"`:''}>
      ${room.usable_rects.map(r=>`<rect ${box(r)} fill="#eef4f5" ${room.boundingBox?'stroke="#708590" stroke-dasharray="60 30"':''}/>`).join('')}
      ${room.outline?.length?`<polygon points="${room.outline.map(([x,y])=>x+','+y).join(' ')}" fill="#eef4f5" stroke="#294551" stroke-width="${line}" fill-rule="evenodd"/>`:''}
      ${room.obstacles.map(o=>`<rect ${box(o.rect)} fill="#d3dde3"/>`).join('')}
      ${room.walls.map(w=>`<line ${edge(w.line)} stroke="#294551" stroke-width="${line}"/>`).join('')}
      ${[...room.doors.map(d=>d.line),...room.open_edges].map(l=>`<line ${edge(l)} stroke="#63a2b3" stroke-width="${line*1.4}"/>`).join('')}
      ${chooseRooms&&room.outline?.length?`<text x="${room.outline.reduce((n,p)=>n+p[0],0)/room.outline.length}" y="${room.outline.reduce((n,p)=>n+p[1],0)/room.outline.length}" text-anchor="middle" font-size="${font}" fill="#294551">${esc(roomTitle(room))}</text>`:''}
      ${chooseRooms && room.usable_rects.length ? `<text x="${room.usable_rects[0]![0]+font}" y="${room.usable_rects[0]![1]+font*2}" font-size="${font}" fill="#294551">${esc(roomTitle(room))}</text>`:''}</g>`).join('')}
    <g ${chooseRooms?'pointer-events="none"':''}>${items.map((i,n)=>{
      const r=i.rect;if(!r)return'';
      const color=['#bbd6cb','#e2d0ac','#bdcede','#d6c8db'][n%4];
      const label=name(i.class) + (i.envelope ? ' envelope' : '');
      return `<rect ${box(r)} fill="${color}" stroke="${selected===i.id?'#247b90':'#708590'}" stroke-width="${selected===i.id?line*2:line/2}" ${i.envelope?`stroke-dasharray="${line*2} ${line}"`:''}/>
        <text x="${(r[0]+r[2])/2}" y="${(r[1]+r[3])/2+font*.22}" text-anchor="middle" font-size="${Math.min(font,(r[2]-r[0])/(label.length*.6))}" fill="#243a43">${esc(label)}</text>
        ${interactive?`<rect ${box(r)} class="pk-provider-handle" fill="transparent" data-provider-piece="${esc(i.id)}"/>`:''}`;
    }).join('')}</g>
    <g pointer-events="none">
      ${review?.swings.map(o=>`<polygon points="${coords(o.points)}" fill="#ffbd58" fill-opacity=".29" stroke="#ab6405" stroke-width="${line/2}"><title>Door swing area ${esc(o.id)}</title></polygon>`).join('')??''}
      ${paths?.filter(p=>p.reachable).map(p=>`<polyline points="${coords(p.path)}" fill="none" stroke="#fff" stroke-width="${line*2.4}"/><polyline points="${coords(p.path)}" fill="none" stroke="#067d62" stroke-width="${line*1.3}"/>`).join('')??''}
      ${openings.map(o=>`<line ${edge(o.line)} stroke="#007b86" stroke-width="${line*2}" stroke-dasharray="${line*2} ${line}"><title>${esc(o.label)} (estimated)</title></line>
      <text x="${(o.line[0][0]+o.line[1][0])/2+font*.3}" y="${(o.line[0][1]+o.line[1][1])/2-font*.3}" font-size="${font*.8}" fill="#005862">${esc(o.id)}</text>`).join('')}</g>${draft?`<text x="${x}" y="${y-pad*.25}" font-size="${font}" fill="#834718">UNVERIFIED PROVIDER PROPOSAL</text>`:''}</svg>`;
}

const generationLabels={
  preparing:'Preparing the request',
  waiting:'Request sent · Waiting for DeepSeek',
  testWaiting:'Request sent · Waiting for the test transport',
  processing:'Provider response received · Processing',
  complete:'Generation complete',
  failed:'Generation failed',
} as const;
type GenerationStage=keyof typeof generationLabels;
function elapsedLabel(seconds:number){
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}

export class ProviderWorkspace {
  private view:View;
  private page:Page='overview';
  private roomId:string;
  private candidateId:string|null;
  private piece:string|null=null;
  private draftCandidate=0;
  private draftPiece:string|null=null;
  private busy=false;
  private tried=false;
  private notice='';
  private failed=false;
  private dirty=false;
  private receipt:unknown;
  private generation:{started:number;stage:GenerationStage;finished?:number}|null=null;
  private clock:ReturnType<typeof setInterval>|undefined;
  private rawReply:string|null=null;
  private pdfUrl:string|null=null;
  private pointer:{id:number;target:SVGRectElement;map:(x:number,y:number)=>Pt|null;
    session:DragSession;axis:'x'|'y'|'both'}|null=null;
  constructor(private opened:Opened,private redraw:()=>void,private download:(name:string,text:string)=>void,private openReplay:(opened:Opened)=>void) {
    this.view=opened;this.roomId=opened.selection?.roomId||opened.brief.rooms[0]?.id||'';
    this.rawReply=opened.rawReply??null;
    if(this.rawReply!==null){
      this.draftCandidate=opened.draftCandidate??0;
      this.page=opened.draftCandidate!==undefined?'draft-editor':'drafts';
    }
    this.candidateId=opened.selection?.candidateId??null;this.tried=opened.attempted;
  }
  get hasUnsaved(){return this.dirty;}
  get working(){return this.busy;}
  dispose(){clearInterval(this.clock);this.releasePdf();}
  private releasePdf(){if(this.pdfUrl)URL.revokeObjectURL(this.pdfUrl);this.pdfUrl=null;}
  private get draftProposals(){
    return readDrafts(this.view.draftReply??this.rawReply??'',this.view.brief.rooms);
  }
  private get outlineOnly(){return this.view.brief.rooms.some(r=>r.displayOnly);}
  private get currentDraft(){return this.draftProposals.drafts[this.draftCandidate];}
  private async moveDraft(item:string,dx:number,dy:number){
    if(!dx&&!dy)return;
    await this.operation(async()=>{
      this.set(await providerWorkspaceRequest('draft-move',{id:this.opened.id,move:{candidate:this.draftCandidate,item,dx,dy}}));
      this.dirty=true;this.status('Draft placement updated.');
    });
  }
  private get room(){return this.view.brief.rooms.find(r=>r.id===this.roomId)??this.view.brief.rooms[0];}
  private get layout(){return this.view.layouts.find(c=>c.id===this.candidateId);}
  private axis(id:string){return this.view.axes[this.candidateId??'']?.[id]??'fixed';}
  private set(v:View){this.releasePdf();this.view=v;this.rawReply=v.rawReply??this.rawReply;}
  private pdfLink(){
    if(!this.view.pdf)return null;
    this.pdfUrl??=URL.createObjectURL(new Blob([Uint8Array.from(atob(this.view.pdf),c=>c.charCodeAt(0))],{type:'application/pdf'}));
    return this.pdfUrl;
  }
  private elapsed(){
    const run=this.generation;
    return run?Math.floor(((run.finished??performance.now())-run.started)/1000):0;
  }
  private get matchedMode(){
    return this.opened.condition?.reasoningEffort==='high'&&this.opened.condition.maxTokens===128_000;
  }
  private get replayAvailable(){
    const v=this.view;
    if(v.origin!=='reopened'||!this.opened.condition?.thinking||this.opened.capability==='disabled')return false;
    return this.matchedMode
      ? v.recordedOrigin==='deepseek'&&v.recordedRun?.thinking===true&&v.recordedRun.reasoningEffort==='low'&&
        v.recordedRun.maxTokens===128_000&&v.recordedRun.timeoutMs===this.opened.condition.timeoutMs
      : !v.recordedRun?.thinking;
  }
  private caption(){
    const run=this.generation;
    if(!run)return '';
    const elapsed=this.elapsed();
    return `<div class="pk-run-caption" id="provider-run-caption" data-stage="${run.stage}">
      <span id="provider-run-phase">${generationLabels[run.stage]}</span>
      <span>Elapsed <time id="provider-run-time" datetime="PT${elapsed}S">${elapsedLabel(elapsed)}</time></span>
      <span class="pk-run-announcement" role="status" aria-atomic="true"></span>
    </div>`;
  }
  private announcePhase(){
    const announcement=document.querySelector('.pk-run-announcement');
    const run=this.generation;
    if(announcement&&run)announcement.textContent=generationLabels[run.stage];
  }
  private generationStage(stage:GenerationStage){
    if(!this.generation||this.generation.stage===stage)return;
    this.generation.stage=stage;
    const caption=document.querySelector<HTMLElement>('#provider-run-caption');
    const phase=document.querySelector('#provider-run-phase');
    if(caption)caption.dataset.stage=stage;
    if(phase)phase.textContent=generationLabels[stage];
    this.announcePhase();
  }
  private tick(){
    const time=document.querySelector<HTMLTimeElement>('#provider-run-time');
    if(!time)return;
    const elapsed=this.elapsed(), duration=`PT${elapsed}S`;
    if(time.dateTime===duration)return;
    time.dateTime=duration;
    time.textContent=elapsedLabel(elapsed);
  }
  private async generate(){
    this.busy=true;this.tried=true;this.page='running';
    this.notice='';this.failed=false;
    this.generation={started:performance.now(),stage:'preparing'};
    this.redraw();
    document.querySelector('#provider-run-caption')?.scrollIntoView({block:'nearest'});
    requestAnimationFrame(()=>{
      if(this.generation?.stage==='preparing')this.announcePhase();
    });
    this.clock=setInterval(()=>this.tick(),1000);
    try {
      const result=await providerWorkspaceRequest('generate',{id:this.opened.id,authorize:true},phase=>{
        if(phase.startsWith('Waiting for'))this.generationStage(this.opened.capability==='stub'?'testWaiting':'waiting');
        if(phase.startsWith('Preparing proposals'))this.generationStage('processing');
      },receipt=>{
        this.receipt=receipt;
        const metadata=receipt as {finishReason?:unknown; httpStatus?:unknown; outputPresent?:unknown};
        if(typeof metadata.httpStatus==='number'||typeof metadata.outputPresent==='boolean')this.generationStage('processing');
      });
      this.set(result);
      this.page=this.rawReply!==null?'drafts':'choices';this.dirty=true;
      this.generation.stage='complete';
    } catch(error) {
      this.generation.stage='failed';
      this.notice=(error as Error).message;this.failed=true;
    } finally {
      this.generation.finished=performance.now();
      clearInterval(this.clock);this.busy=false;
      this.redraw();
      requestAnimationFrame(()=>this.announcePhase());
    }
  }
  render(){
    const v=this.view,room=this.room,l=this.layout,disable=this.busy?'disabled':'';
    const origin=v.origin==='stub'?'Injected test response':v.origin==='deepseek'?'DeepSeek response':v.origin==='reopened'?`Saved response · recorded as ${v.recordedOrigin==='deepseek'?'DeepSeek':'test transport'}`:'Prepared geometry';
    const sources=[v.original,v.dimensioned].map((i,n)=>`<figure><img alt="${n?'Dimensioned':'Original'} plan" src="data:${esc(i.mediaType)};base64,${esc(i.base64)}"><figcaption>${n?'Dimensioned':'Original'}</figcaption></figure>`).join('');
    const routes=v.routeReview;
    const routeSummary=(candidate:number)=>{
      const result=routes?.candidates[candidate];
      if(!routes||!result)return '';
      const original=new Set(routes.baseline.filter(r=>r.reachable).map(r=>r.id));
      const roomName=(id:string)=>v.brief.rooms.find(a=>a.id===id)?.label??id;
      const inaccessible=result.rooms.filter(r=>!r.reachable&&original.has(r.id)).map(r=>roomName(r.id));
      const noBaseline=routes.baseline.filter(r=>!r.reachable).map(r=>roomName(r.id));
      const paths=!result.complete?'Some furniture footprints could not be drawn reliably.'
        :!routes.routeAvailable?'The geometry does not establish connected doorways and room targets.'
        :!result.rooms.length?'Walking paths could not be calculated for this proposal.'
        :[`${inaccessible.length?`No ${routes.widthMm} mm route found to ${esc(inaccessible.join(', '))} with this layout.`:!noBaseline.length?'Found to all tested rooms.':''}`,
          noBaseline.length?`Unverified even without furniture: ${esc(noBaseline.join(', '))}.`:''].join(' ');
      return `<p><strong>${routes.source==='estimated'?'Estimated':'Calculated'} ${routes.widthMm} mm routes:</strong> ${paths}
        ${result.swingHits.length?`Possible door-swing overlap: ${esc(result.swingHits.map(h=>h.doorId+' / '+h.itemId).join(', '))}.`:''}</p>`;
    };
    const routeLegend=routes?`<p>${routes.routeAvailable?`Green lines show automatically calculated ${routes.widthMm} mm paths from the entry. `:'Walking paths are unverified. '}
      ${routes.swings.length?'Amber shows supplied door-swing areas. ':''}
      ${routes.unknownSwingIds?.length?`Unknown swing direction: ${esc(routes.unknownSwingIds.join(', '))}. Outlined swing areas may be possible rather than confirmed. `:''}
      ${routes.source==='estimated'?'These paths use estimated geometry, not verified measurements.':'These checks use the supplied plan geometry, not on-site measurements.'}</p>`:
      '<p>Walking paths and door swings are unverified: this plan does not supply enough connected doorway and floor geometry.</p>';
    const rooms=v.brief.rooms.map(r=>btn(esc(roomTitle(r)),'room',`data-room="${esc(r.id)}"`));
    const draftIndex=(id:string|null)=>this.draftProposals.drafts.findIndex(c=>c.id===id);
    const review=()=>`<h1>Plan overview</h1>${this.caption()}${routeLegend}<p>${this.outlineOnly?'Review the supplied room outlines. Fit and circulation are unverified.':'Explore the rooms included in the geometry file.'}</p>
      <div class="pk-overview"><div class="pk-surface pk-drawing"><div class="pk-provider-canvas">${renderPlan(v.brief.rooms,l?.items??[],false,null,true,v.brief.thresholds,false,v.brief.previewOpenings,routes,routes?.baseline)}</div></div>
      <aside class="pk-surface pk-sidebar"><h2>Rooms</h2><div class="pk-pieces">${rooms.join('')}</div><details><summary>Original and dimensioned views</summary><div class="pk-reference">${sources}</div></details></aside></div>`;
    const choices=()=>room?.displayOnly?`<h1>${esc(roomTitle(room))}</h1><p>Sampled room outline. Fit is unverified. To move furniture, open a proposal.</p><div class="pk-provider-canvas">${renderPlan([room],[],false,null)}</div>`:room?`<h1>${esc(roomTitle(room))}</h1>${!room.usable?'<p>This room is included as plan context.</p>':''}
      ${v.layouts.length?`<div class="pk-options">${v.layouts.map((c,i)=>`<button class="pk-option pk-surface" data-provider="choose" data-candidate="${esc(c.id)}">
        ${renderPlan(v.brief.rooms,c.items,false,null,false,v.brief.thresholds,false,v.brief.previewOpenings,routes,routes?.candidates[draftIndex(c.id)]?.rooms)}<span class="pk-option-info"><strong>Layout ${i+1}</strong><span>${esc(c.summary)}</span></span></button>`).join('')}</div>`:
        `<p>${this.tried?'No checked layouts are available.':'Generate once to see checked options for this room and the rest of the plan.'}</p>`}`:'<p>No checked layouts are available.</p>';
    const edit=()=>{
      if(!room)return '';
      const items=l?.items.filter(i=>i.roomId===room.id)??[];
      const selected=this.piece??items.find(i=>i.rect)?.id??null, axis=selected?this.axis(selected):'fixed';
      const freeIndex=draftIndex(this.candidateId);
      return `<h1>Edit ${esc(roomTitle(room))}</h1>${routeSummary(freeIndex)}${routeLegend}<p>This view preserves the checked proposal rules. Open the free editor to move floor pieces off walls.</p>
        ${freeIndex>=0?btn('Open free editor','draft-select',`data-draft="${freeIndex}"`,true):''}
        <div class="pk-editor-grid"><div class="pk-surface pk-drawing pk-provider-canvas is-editor">${renderPlan([room],items,true,selected)}</div>
        <aside class="pk-surface pk-sidebar"><h2>Furniture</h2><div class="pk-pieces">${items.map(i=>btn(esc(name(i.class)),'piece',`data-item="${esc(i.id)}" aria-pressed="${i.id===selected}"`)).join('')}</div>
        ${selected&&axis!=='fixed'?`<div class="pk-actions">${[['←',-20,0],['→',20,0],['↑',0,-20],['↓',0,20]].filter(([,x,y])=>axis==='both'||(axis==='x'?y===0:x===0)).map(([symbol,x,y])=>btn(String(symbol),'nudge',`data-item="${esc(selected)}" data-x="${x}" data-y="${y}" aria-label="Move ${symbol} 20 mm" ${disable}`)).join('')}</div>`:''}
        <details><summary>Tradeoffs</summary><p>${esc(l?.tradeoffs??'')}</p></details></aside></div>`;
    };
    const drafts=()=>{
      const raw=this.rawReply!;
      const proposals=this.draftProposals;
      return `<h1>Results overview</h1><p class="pk-results-label">Unverified proposals</p>
        <p>Provider proposals and any draft edits. Furniture may overlap, block access, or have incorrect dimensions. The drawings use supplied coordinates and are cropped to the plan area.</p>
        ${this.outlineOnly?'<p>Sampled room outlines. Teal dashed lines mark estimated doorways and openings. Physical fit is unverified.</p>':v.approximate?'<p>Approximate plan reference. Dashed room boxes show supplied bounds. The geometry has not been verified.</p>':''}
        ${routeLegend}
        ${btn('Download raw response','download-response')}
        ${proposals.drafts.length?'':'<p>No proposals could be drawn from this response. Review the original response below.</p>'}
        <div class="pk-results-grid">${proposals.drafts.map((c,n)=>`<article class="pk-surface pk-drawing">
          <h2>Proposal ${n+1}</h2><p>${esc(c.summary)}</p>${routeSummary(n)}
          <div class="pk-provider-canvas">${renderPlan(v.brief.rooms,c.items,false,null,false,v.brief.thresholds,true,v.brief.previewOpenings,routes,routes?.candidates[n]?.rooms)}</div>
          ${c.items.some(i=>i.rect)?btn('Select and edit draft','draft-select',`data-draft="${n}"`,true):''}
          ${c.items.some(i=>i.rect)?btn('Download unverified drawing','download-draft',`data-draft="${n}"`):''}
          <p>${esc(c.tradeoffs)}</p>
          <details><summary>Furniture and drawing notes</summary><ul>${c.items.map(i=>
            `<li><strong>${esc(i.id || i.class)} ${esc(i.variant)}</strong> · ${esc(i.note)}</li>`).join('')}</ul></details>
          ${c.omissions.length?`<details><summary>Omissions</summary><ul>${c.omissions.map(o=>`<li>${esc(o)}</li>`).join('')}</ul></details>`:''}
        </article>`).join('')}</div>
        ${proposals.issues.length?`<details><summary>Provider notes</summary><ul>${proposals.issues.map(i=>`<li>${esc(i)}</li>`).join('')}</ul></details>`:''}
        <details><summary>View raw response</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(raw)}</pre></details>`;
    };
    const running=()=>`<section class="pk-running"><div class="pk-running-art pk-provider-canvas">${renderPlan(v.brief.rooms,[],false,null,false,v.brief.thresholds)}</div>
      <div><h1>${this.failed?'Generation ended':'Generating layout options'}</h1>${this.caption()}
      ${this.failed?`<p class="pk-error" role="alert">${esc(this.notice)}</p><p>This attempt ended. The app made no automatic retry. Return to the plan or open a saved project.</p>${btn('Return to plan','overview')} ${this.opened.fictionalPreview?'<button class="pk-button pk-primary" data-act="packet-fictional">Open a fresh fictional plan</button>':''}`:'<p>Keep this page open until the request completes.</p>'}</div></section>`;
    const draftEditor=()=>{
      const draft=this.currentDraft;
      if(!draft)return `<h1>Draft unavailable</h1>${btn('All proposals','draft-results')}`;
      const items=draft.items.filter(i=>i.rect);
      const active=items.find(i=>i.id===this.draftPiece)??items[0];
      const axis=active?.dragAxis;
      return `<h1>Edit proposal ${this.draftCandidate+1}</h1><p class="pk-results-label">${routes?'Unverified draft · Automatic route check':'Unverified draft · Travel clearance not checked'}</p>
        ${routeSummary(this.draftCandidate)}${routeLegend}
        <p>Drag any floor piece in any direction. A rejected move leaves the previous position in place.
          ${routes?'Walking paths update after each accepted move. Drafts can still show blocked routes for review.':''}</p>
        ${this.outlineOnly&&!routes?'<p>Drops check the drawn room outline and furniture overlap only. Teal dashed lines are estimated openings, not verified door swings or walking paths.</p>':''}
        <div class="pk-editor-grid"><div class="pk-surface pk-drawing pk-provider-canvas is-editor">${renderPlan(v.brief.rooms,items,true,active?.id??null,false,v.brief.thresholds,true,v.brief.previewOpenings,routes,routes?.candidates[this.draftCandidate]?.rooms)}</div>
          <aside class="pk-surface pk-sidebar"><h2>Furniture</h2><div class="pk-pieces">${items.map(i=>
            btn(esc(name(i.class)),'draft-piece',`data-item="${esc(i.id)}" aria-pressed="${i.id===active?.id}"`)).join('')}</div>
          ${active&&axis?`<div class="pk-actions">${[['←',-20,0],['→',20,0],['↑',0,-20],['↓',0,20]].filter(([,x,y])=>
            axis==='both'||(axis==='x'?y===0:x===0)).map(([label,x,y])=>btn(String(label),'draft-nudge',
            `data-item="${esc(active.id)}" data-x="${x}" data-y="${y}" aria-label="Move ${label} 20 mm" ${disable}`)).join('')}</div>`:''}
          ${v.draftMoves?btn('Undo last draft move','draft-undo',disable):''}
          <details><summary>Proposal notes</summary><p>${esc(draft.tradeoffs)}</p></details>
          </aside></div>`;
    };
    const pdf=this.page==='pdf'?this.pdfLink():null;
    return `<section id="provider-plan" data-provider-page="${this.page}">
      <div class="pk-actions">${!['overview','running'].includes(this.page)?btn('Plan overview','overview'):''}
      ${this.page==='draft-editor'?btn('All proposals','draft-results'):''}${this.page==='editor'?btn('Room options','choices'):''}
      ${v.attempted&&this.page!=='drafts'?btn('Unverified proposals','drafts',disable):''}
      ${this.page==='drafts'?btn('Checked options','choices'):''}
      ${v.attempted?btn('Save project','save',disable):''}${v.pdf&&this.page!=='drafts'?btn('PDF result','pdf',disable):''}</div>
      ${this.replayAvailable
        ?btn(this.matchedMode?'Prepare matched High 128K replay':'Prepare same inputs for thinking replay','prepare-replay',disable):''}
      ${this.opened.condition?.thinking?`<p class="pk-status" id="provider-condition">DeepSeek Flash · Thinking on (${this.opened.condition.reasoningEffort==='low'?'low':'high'} effort)${this.opened.condition.maxTokens?` · ${this.opened.condition.maxTokens.toLocaleString('en-US')} output token cap`:''} · Up to 35 minutes</p>`:''}
      ${v.recordedRun?`<p class="pk-status" id="provider-recorded-condition">Recorded run: thinking ${v.recordedRun.thinking?`on (${v.recordedRun.reasoningEffort==='low'?'low':'high'} effort)`:'off'}${v.recordedRun.maxTokens?` · ${v.recordedRun.maxTokens.toLocaleString('en-US')} output token cap`:''} · ${(v.recordedRun.elapsedMs/1000).toFixed(1)} seconds</p>`:''}
      ${this.receipt?btn('Download run receipt','download-receipt',disable):''}
      <p class="pk-status" id="provider-origin">${esc(origin)} · Physical fit unverified</p>
      <p class="pk-status ${this.failed?'pk-error':''}" id="provider-status" role="status">${this.page==='running'?'':esc(this.notice)}</p>
      ${!['overview','running'].includes(this.page)?this.caption():''}
      ${this.page==='running'?running():this.page==='draft-editor'?draftEditor():this.page==='overview'?review():this.page==='choices'?choices():this.page==='editor'?edit():this.page==='drafts'?drafts():
        pdf?`<h1>Checked layouts PDF</h1><a class="pk-button" href="${esc(pdf)}" download="layout-ai-checked-layouts.pdf">Download PDF</a><iframe title="Checked layouts PDF" class="pk-provider-pdf" src="${esc(pdf)}"></iframe>`:''}
      ${!this.tried&&this.matchedMode&&!this.opened.matchedReplay?'<p>Open the saved Low 128K run to prepare a matched High 128K replay.</p>':''}
      ${!v.generationBlocked&&!this.tried&&(!this.matchedMode||this.opened.matchedReplay)&&this.opened.capability!=='disabled'?`<div class="pk-provider-generate"><label><input id="provider-authorize" type="checkbox" ${disable}> ${this.opened.capability==='stub'?'Authorize injected test generation':'Authorize one DeepSeek request with these plan files'}</label>
        ${btn(this.opened.capability==='stub'?'Generate with test transport':'Generate with DeepSeek','generate',disable,true)}</div>`:''}
      ${!this.tried&&v.generationBlocked?'<p>This outline-only file is for review. To generate layouts, upload the original reference JSON with both plan views.</p>':''}
      ${!this.tried&&!v.generationBlocked&&this.outlineOnly&&this.opened.capability!=='disabled'?'<p>Generation uses the two plan views and supplied geometry. Proposals can be viewed and edited, but physical fit remains unverified.</p>':''}
      ${!this.tried&&this.opened.capability==='disabled'?'<p>DeepSeek generation is disabled on this local server.</p>':''}
      ${v.diagnostics.length?`<details><summary>Fit feedback</summary><ul>${v.diagnostics.map(x=>`<li>${esc(x.detail)}</li>`).join('')}</ul></details>`:''}
      </section>`;
  }
  private status(message:string,failed=false){this.notice=message;this.failed=failed;this.redraw();}
  private async operation(job:()=>Promise<void>){
    if(this.busy)return;
    this.busy=true;
    try{await job();}catch(error){this.status((error as Error).message,true);}
    finally{this.busy=false;this.redraw();}
  }
  async action(button:HTMLElement|SVGElement,authorized:boolean) {
    const {provider:act,room,candidate,item,x,y}=button.dataset;
    if(this.busy)return;
    if(act==='room'&&room){this.roomId=room;this.piece=null;this.page='choices';this.redraw();return;}
    if(act==='overview'||act==='choices'||act==='pdf'){this.page=act;this.redraw();return;}
    if(act==='draft-results'){this.page='drafts';this.notice='';this.failed=false;this.redraw();return;}
    if(act==='draft-select'){
      const index=Number(button.dataset.draft);
      if(!this.draftProposals.drafts[index])return;
      this.draftCandidate=index;this.draftPiece=null;this.notice='';this.failed=false;this.page='draft-editor';this.redraw();return;
    }
    if(act==='draft-piece'&&item){this.draftPiece=item;this.redraw();return;}
    if(act==='draft-nudge'&&item)await this.moveDraft(item,Number(x),Number(y));
    if(act==='draft-undo')await this.operation(async()=>{
      this.set(await providerWorkspaceRequest('draft-undo',{id:this.opened.id}));
      this.draftCandidate=this.view.draftCandidate??this.draftCandidate;
      this.dirty=true;this.status('Last draft move undone.');
    });
    if(act==='choose'&&candidate){this.candidateId=candidate;this.piece=null;this.page='editor';this.redraw();return;}
    if(act==='piece'&&item){this.piece=item;this.redraw();return;}
    if(act==='generate'&&!this.view.generationBlocked){
      if(!authorized){this.status('Confirm this one generation request first.',true);return;}
      if(this.tried)return;
      await this.generate();
    }
    if(act==='prepare-replay')await this.operation(async()=>{
      const saved=await providerWorkspaceRequest('save',{id:this.opened.id,selection:{roomId:this.roomId,candidateId:null}});
      const prepared=await providerWorkspaceRequest('replay-inputs',saved);
      this.dispose();
      this.openReplay(prepared);
    });
    if(act==='drafts')await this.operation(async()=>{
      if(this.rawReply===null){
        const saved=await providerWorkspaceRequest('save',{id:this.opened.id,selection:{roomId:this.roomId,candidateId:null}});
        if(typeof saved.reply!=='string')throw Error('The original response is unavailable.');
        this.rawReply=saved.reply;
      }
      this.notice='';this.failed=false;this.page='drafts';
    });
    if(act==='download-draft'&&this.rawReply!==null){
      const index=Number(button.dataset.draft);
      const draft=this.draftProposals.drafts[index];
      if(draft?.items.some(i=>i.rect))this.download(`unverified-proposal-${index+1}.svg`,
        renderPlan(this.view.brief.rooms,draft.items,false,null,false,this.view.brief.thresholds,true));
    }
    if(act==='download-receipt'&&this.receipt)this.download('layoutai-provider-run-receipt.json',JSON.stringify(this.receipt,null,2));
    if(act==='download-response'&&this.rawReply!==null)this.download('layoutai-provider-response.json',this.rawReply);
    if(act==='nudge'&&item)await this.move(item,Number(x),Number(y));
    if(act==='save')await this.operation(async()=>{
      const saved=await providerWorkspaceRequest('save',{id:this.opened.id,selection:{roomId:this.roomId,candidateId:this.candidateId},draftCandidate:this.page==='draft-editor'?this.draftCandidate:undefined});
      this.download('layoutai-provider-project.json',JSON.stringify(saved));this.dirty=false;this.status('Project saved.');
    });
  }
  private async move(item:string,dx:number,dy:number){
    if(!dx&&!dy)return;
    await this.operation(async()=>{
      this.status('Checking the new position across the plan…');
      try{
        this.set(await providerWorkspaceRequest('edit',{id:this.opened.id,move:{candidateId:this.candidateId,itemId:item,dx,dy}}));
        this.dirty=true;this.status('Position updated.');
      }catch(error){throw Error(`${(error as Error).message} The piece returned to its last position.`);}
    });
  }
  down(e:PointerEvent){
    if(this.busy||!e.isPrimary||e.button!==0)return;
    const target=(e.target as Element|null)?.closest<SVGRectElement>('[data-provider-piece]'), svg=target?.ownerSVGElement;
    const id=target?.dataset.providerPiece;
    if(!target||!svg||!id)return;
    const draft=this.page==='draft-editor';
    const axis=draft?this.currentDraft?.items.find(i=>i.id===id)?.dragAxis:this.axis(id);
    if(!axis||axis==='fixed')return;
    const map=svgMapper(svg),at=map(e.clientX,e.clientY);
    if(!at)return;
    if(draft)this.draftPiece=id;else this.piece=id;
    this.pointer={id:e.pointerId,target,map,session:new DragSession(id,at,at,1),axis};
    target.setPointerCapture(e.pointerId);e.preventDefault();
  }
  pointerMove(e:PointerEvent){
    const p=this.pointer;
    if(!p||p.id!==e.pointerId)return;
    const at=p.map(e.clientX,e.clientY);if(!at)return;
    const {dx,dy}=p.session.deltaAt(at);
    p.target.setAttribute('transform',`translate(${p.axis==='y'?0:dx} ${p.axis==='x'?0:dy})`);
    p.target.setAttribute('fill','#6d9eaa66');
  }
  async up(e:PointerEvent){
    const p=this.pointer;if(!p||p.id!==e.pointerId)return;
    const at=p.map(e.clientX,e.clientY);this.cancel();
    if(!at)return;
    const {dx,dy}=p.session.deltaAt(at);
    const x=p.axis==='y'?0:Math.round(dx), y=p.axis==='x'?0:Math.round(dy);
    if(this.page==='draft-editor')await this.moveDraft(p.session.instanceId,x,y);
    else await this.move(p.session.instanceId,x,y);
  }
  cancel(){const p=this.pointer;if(!p)return;this.pointer=null;p.target.removeAttribute('transform');p.target.setAttribute('fill','transparent');}
}
