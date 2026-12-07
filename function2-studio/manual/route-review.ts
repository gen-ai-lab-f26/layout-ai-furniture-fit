import {z} from 'zod';
import {routeWitnessFinder} from '../owner-contract/access.ts';
import type {PlanBrief} from '../owner-contract/brief.ts';
import {hitsArc} from '../owner-contract/evaluate-geometry.ts';
import {readDrafts} from '../ui/provider-drafts.ts';

type P=[number,number];
type Rect=[number,number,number,number];
type Room=Parameters<typeof readDrafts>[1][number];
const n=z.number().finite().min(0).max(100_000);
const pt=z.tuple([n,n]);
const rect=z.tuple([n,n,n,n]).refine(([x,y,X,Y])=>x<X&&y<Y);
const id=z.string().regex(/^[\w.-]{1,100}$/);
const hex=z.string().regex(/^[a-f0-9]{64}$/);
const poly=z.array(pt).min(3).max(512);
const packet=z.object({
  schema:z.literal('layoutai.estimated-route-evidence/v1'), originalSha256:hex, dimensionedSha256:hex, briefSha256:hex,
  gridMm:z.number().min(10).max(80), frame:rect, floor:z.array(poly).min(1).max(24),
  hall:poly, thresholds:z.array(rect).max(30), fixed:z.array(rect).max(150), entry:rect,
  goals:z.array(z.object({roomId:id,area:rect})).min(1).max(12),
  swings:z.array(z.object({id,center:pt,radius:n,start:z.number().min(-360).max(360),end:z.number().min(-360).max(360)})).max(40),
}).strict();
type Evidence=z.infer<typeof packet>;
type AccessResult={rooms:{id:string;reachable:boolean;path:P[]}[];swingHits:{doorId:string;itemId:string}[];complete:boolean};
const widthMm=800;
const contains=(x:number,y:number,r:Rect)=>x>=r[0]&&x<=r[2]&&y>=r[1]&&y<=r[3];
const inside=(x:number,y:number,p:P[])=>p.reduce((hit,[a,b],i)=>{
  const [A,B]=p[(i+1)%p.length]!;
  return (b>y)!==(B>y)&&x<(A-a)*(y-b)/(B-b)+a ? !hit : hit;
},false);
function computeMask(e:Evidence,w:number,h:number){
  const [ox,oy]=e.frame, g=e.gridMm, mask=new Uint8Array(w*h);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=ox+(i+.5)*g,y=oy+(j+.5)*g;
    if((e.floor.some(p=>inside(x,y,p))||e.thresholds.some(r=>contains(x,y,r)))&&!e.fixed.some(r=>contains(x,y,r)))mask[j*w+i]=1;
  }
  return mask;
}
function trace(e:Evidence,w:number,h:number,base:Uint8Array,footprints:Rect[]) {
  const [ox,oy]=e.frame,g=e.gridMm,mask=base.slice();
  for(const [x,y,X,Y] of footprints){
    const l=Math.max(0,Math.floor((x-ox)/g)),r=Math.min(w,Math.ceil((X-ox)/g));
    if(r<=l)continue;
    for(let j=Math.max(0,Math.floor((y-oy)/g));j<Math.min(h,Math.ceil((Y-oy)/g));j++) mask.fill(0,j*w+l,j*w+r);
  }
  const prefix=new Uint16Array((w+1)*h);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++)prefix[j*(w+1)+i+1]=prefix[j*(w+1)+i]!+mask[j*w+i]!;
  // Erode open floor by a radius-400-mm disc plus a half-cell diagonal.
  // This remains a raster estimate; it is not evidence of as-built dimensions.
  const radius=widthMm/(2*g)+Math.SQRT2/2,n=Math.floor(radius);
  const disks=Array.from({length:2*n+1},(_,i)=>Math.floor(Math.sqrt(radius*radius-(i-n)**2)));
  const ok=(x:number,y:number)=>{
    if(x<n||x>=w-n||y<n||y>=h-n)return false;
    for(let i=0;i<disks.length;i++){
      const k=disks[i]!, o=(y+i-n)*(w+1);
      if(prefix[o+x+k+1]!-prefix[o+x-k]! !== 2*k+1)return false;
    }
    return true;
  };
  const visited=new Int32Array(w*h).fill(-2),queue=new Int32Array(w*h);
  let tail=0;
  const center=(k:number):P=>[ox+(k%w+.5)*g,oy+(Math.floor(k/w)+.5)*g];
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const k=j*w+i;
    if(contains(...center(k),e.entry)&&ok(i,j)){visited[k]=-1;queue[tail++]=k;}
  }
  const ends=new Map<string,number>();
  for(let head=0;head<tail&&ends.size<e.goals.length;head++){
    const k=queue[head]!,x=k%w,y=Math.floor(k/w);
    const pos=center(k);
    for(const goal of e.goals) if(!ends.has(goal.roomId)&&contains(...pos,goal.area)) ends.set(goal.roomId,k);
    for(const [a,b] of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]] as P[]){
      if(a<0||a>=w||b<0||b>=h)continue;
      const to=b*w+a;
      if(visited[to]===-2&&ok(a,b)){visited[to]=k;queue[tail++]=to;}
    }
  }
  return e.goals.map(({roomId:id})=>{
    const found=ends.get(id), path:P[]=[];
    for(let k=found??-1;k>=0;k=visited[k]!) path.push(center(k));
    // Keep only bends to keep payload small.
    const simplified=path.filter((p,i)=>{
      const a=path[i-1],b=path[i+1];
      return !a||!b||!(Math.abs((a[0]-p[0])*(b[1]-p[1])-(a[1]-p[1])*(b[0]-p[0]))<0.01);
    }).reverse();
    return {id,reachable:found!==undefined,path:simplified};
  });
}
function hitSwing(r:Rect,s:Evidence['swings'][number],step:number){
  const [a,b]=s.center, l=Math.max(r[0],a-s.radius),top=Math.max(r[1],b-s.radius),R=Math.min(r[2],a+s.radius),B=Math.min(r[3],b+s.radius);
  if(l>=R||top>=B)return false;
  for(let x=l+Math.min(step/2,(R-l)/2);x<R;x+=step)for(let y=top+Math.min(step/2,(B-top)/2);y<B;y+=step){
    const dx=x-a,dy=y-b, angle=(Math.atan2(dy,dx)*180/Math.PI-s.start+720)%360;
    if(dx*dx+dy*dy<s.radius*s.radius&&angle<=s.end-s.start)return true;
  }
  return false;
}
export function makeRouteReview(raw:unknown,identity:{originalSha256:string;dimensionedSha256:string;briefSha256:string}){
  const parsed=packet.safeParse(raw);
  if(!parsed.success)return undefined;
  const e=parsed.data;
  for(const k of ['originalSha256','dimensionedSha256','briefSha256'] as const) if(e[k]!==identity[k])return undefined;
  const [x,y,X,Y]=e.frame,w=Math.round((X-x)/e.gridMm),h=Math.round((Y-y)/e.gridMm);
  if(w<1||h<1||w*h>245_000||w*h*(e.floor.reduce((a,p)=>a+p.length,0)+e.thresholds.length+e.fixed.length)>65_000_000||new Set(e.goals.map(a=>a.roomId)).size!==e.goals.length||
    e.swings.some(s=>s.end<=s.start||s.end-s.start>180||s.radius<=0||s.radius>2000))return undefined;
  const mask=computeMask(e,w,h);
  const baseline=trace(e,w,h,mask,[]);
  if(!baseline.every(r=>r.reachable))return undefined; // Bad evidence cannot be used to blame furniture.
  let lastText:string|undefined,last:AccessResult[]=[];
  return {
    assess(text:string|undefined,rooms:Room[]){
      if(text!==lastText&&text!==undefined){
        let candidates:{items?:{anchor?:{type?:string}}[]}[]=[];
        try {const c=JSON.parse(text)?.candidates;if(Array.isArray(c))candidates=c;}catch{}
        last=readDrafts(text,rooms).drafts.slice(0,12).map((draft,i)=>{
          const pieces=draft.items.flatMap(item=>item.rect?[{id:item.id,rect:item.rect}]:[]);
          const complete=draft.items.every((item,n)=>item.rect!==null||candidates[i]?.items?.[n]?.anchor?.type==='mounted_on');
          const swingHits=e.swings.flatMap(s=>pieces.filter(p=>hitSwing(p.rect,s,e.gridMm/2)).map(p=>({doorId:s.id,itemId:p.id})));
          return {rooms:complete?trace(e,w,h,mask,pieces.map(p=>p.rect)):[],swingHits,complete};
        });
        lastText=text;
      }
      return {widthMm,hall:e.hall,swings:e.swings.map(s=>{
        const [x,y]=s.center;
        return {id:s.id,points:[s.center,...Array.from({length:25},(_,i)=>{
          const t=(s.start+(s.end-s.start)*i/24)*Math.PI/180;
          return [x+s.radius*Math.cos(t),y+s.radius*Math.sin(t)] as P;
        })]};
      }),baseline,candidates:last,source:'estimated' as const,routeAvailable:true,unknownSwingIds:[] as string[]};
    }
  };
}
// Optional estimated circulation geometry for any sampled plan. It binds to
// the visual sources, while the saved project separately hashes the whole JSON.
export function uploadedRouteReview(json:unknown,identity:Parameters<typeof makeRouteReview>[1]){
  if(!json||typeof json!=='object')return undefined;
  const geometry=(json as Record<string,unknown>).circulation;
  if(!geometry||typeof geometry!=='object'||Array.isArray(geometry))return undefined;
  return makeRouteReview({...geometry,briefSha256:identity.briefSha256},identity);
}

/** Same 800 mm graph as the fit checker, using only supplied floor and doorway evidence. */
export function briefRouteReview(brief:PlanBrief){
  const widthMm=800;
  const hall:P[]=[];
  const arcs=brief.rooms.flatMap(room=>room.doors.flatMap(door=>door.arcs.map(arc=>({door,arc}))));
  const unique=[...new Map(arcs.map(a=>[JSON.stringify([a.arc.center,a.arc.r,a.arc.quadrant]),a])).values()];
  const swings=unique.map(({door,arc})=>{
    const start={SE:0,SW:90,NW:180,NE:270}[arc.quadrant];
    return {id:door.id,points:[arc.center,...Array.from({length:25},(_,i)=>{
      const t=(start+90*i/24)*Math.PI/180;
      return [arc.center[0]+arc.r*Math.cos(t),arc.center[1]+arc.r*Math.sin(t)] as P;
    })]};
  });
  const unknownSwingIds=[...new Set(brief.rooms.flatMap(r=>r.doors.filter(d=>d.swing==='unknown').map(d=>d.id)))];
  let trace:ReturnType<typeof routeWitnessFinder>|undefined,baseline:ReturnType<ReturnType<typeof routeWitnessFinder>>=[];
  try{trace=routeWitnessFinder(brief);baseline=trace([]);}catch{trace=undefined;}
  let lastText:string|undefined,candidates:AccessResult[]=[];
  return {
    assess(raw:string|undefined,rooms:Room[]){
      if(raw!==lastText&&raw!==undefined){
        let proposalItems:{items?:{anchor?:{type?:string}}[]}[]=[];
        try{const c=JSON.parse(raw)?.candidates;if(Array.isArray(c))proposalItems=c;}catch{}
        candidates=readDrafts(raw,rooms).drafts.slice(0,12).map((c,i)=>{
          const complete=c.items.every((p,j)=>p.rect?!p.envelope&&brief.rooms.some(r=>r.id===p.roomId):proposalItems[i]?.items?.[j]?.anchor?.type==='mounted_on');
          const pieces=c.items.flatMap(p=>p.rect&&!p.envelope?[{id:p.id,roomId:p.roomId,rect:p.rect}]:[]);
          const swingHits=unique.flatMap(({door,arc})=>pieces.filter(p=>hitsArc(p.rect,arc)).map(p=>({doorId:door.id,itemId:p.id})));
          let paths:AccessResult['rooms']=[];
          if(complete&&trace)try{paths=trace(pieces);}catch{}
          return {rooms:paths,swingHits,complete};
        });
        lastText=raw;
      }
      return {widthMm,hall,swings,baseline,candidates,unknownSwingIds,source:'input' as const,
        routeAvailable:!!trace};
    },
  };
}
