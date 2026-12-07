// Viewer-only projection of reported coordinates. It has no role in validation.
import type { PlanBrief, Rect } from '../owner-contract/brief.ts';

type Line = [[number, number], [number, number]];
type Face = PlanBrief['rooms'][number]['walls'][number]['face'];
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const rows = (value: unknown, limit: number): unknown[] => Array.isArray(value) ? value.slice(0,limit) : [];
const id = (value: unknown): value is string => typeof value === 'string' && /^[\w.-]{1,100}$/.test(value);
const mm = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100_000;
const rect = (value: unknown): value is Rect =>
  Array.isArray(value) && value.length === 4 && value.every(mm) && value[0]!<value[2]! && value[1]!<value[3]!;
function axisLine(value: unknown): Line | null {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(p=>Array.isArray(p)&&p.length===2&&p.every(mm))) return null;
  const [a,b] = value as Line;
  if ((a[0]===b[0]) === (a[1]===b[1])) return null;
  return a[0]>b[0] || a[1]>b[1] ? [b,a] : [a,b];
}

function projectRectGeometry(json: unknown) {
  const input = object(json);
  const legacy = input.brief_version === '0.1' && typeof input.units === 'string' &&
    input.units.startsWith('mm; origin outer top-left; x east, y south');
  const v1 = input.schema === 'layoutai.function2-plan-brief/v1' && input.unit === 'mm' && input.origin === 'outer_top_left';
  const seen = new Set<string>();
  const rooms = legacy || v1 ? rows(input.rooms,20).flatMap(value=>{
    const room = object(value);
    if(!id(room.id)||seen.has(room.id)) return [];
    seen.add(room.id);
    const outlines = rows(legacy?room.rects:room.usable_rects,40).filter(rect);
    const bbox = legacy && !outlines.length && rect(room.bbox);
    const walls = rows(room.walls,100).flatMap(value=>{
      const w = object(value), line = axisLine(w.line);
      return id(w.id) && line && typeof w.face==='string' && ['N','E','S','W'].includes(w.face)
        ? [{id:w.id,face:w.face as Face,line}] : [];
    }).filter((w,_,all)=>all.filter(a=>a.id===w.id).length===1);
    const edges = (field:unknown,limit:number) => rows(field,limit).flatMap(value=>{
      const line = axisLine(legacy || !Array.isArray(value) ? object(value).line : value);
      return line ? [line] : [];
    });
    return [{id:room.id,type:id(room.type)?room.type:'room',usable:room.usable===true,
      usable_rects:bbox?[room.bbox as Rect]:outlines,boundingBox:bbox,walls,
      doors:edges(room.doors,30).map(line=>({line})),open_edges:edges(room.open_edges,40),
      obstacles:rows(room.obstacles,100).flatMap(value=>{
        const shape=object(value), bounds=legacy?shape.bbox:shape.rect;
        return rect(bounds)?[{rect:bounds}]:[];
      })}];
  }) : [];
  return {rooms,thresholds:[]};
}

// Sampled outlines are for rendering only. They are never usable floor rectangles.
type Point = [number,number];
type OutlineRoom = ReturnType<typeof projectRectGeometry>['rooms'][number] & {outline:Point[];label:string;displayOnly:true};
const legacyRoomNames: Record<string,[string,string]> = {
  'Bedroom':['BR','bedroom'],
  'Living / dining':['LD','living'],
  'Master bedroom':['MB','bedroom'],
};
function outlinePoints(input:unknown, factor:number): Point[] | null {
  if(!Array.isArray(input)||input.length<3||input.length>512) return null;
  const points:Point[]=[];
  for(const value of input) {
    if(!Array.isArray(value)||value.length!==2||!value.every(mm)) return null;
    const next:Point=[value[0]!*factor,value[1]!*factor];
    if(!next.every(v=>mm(v)&&v>=0)) return null;
    const prev=points.at(-1);
    if(!prev||Math.hypot(next[0]-prev[0],next[1]-prev[1])>Math.max(0.01,factor*0.25)) points.push(next);
  }
  const first=points[0],last=points.at(-1);
  if(first&&last&&Math.hypot(first[0]-last[0],first[1]-last[1])<=Math.max(0.01,factor*0.25)) points.pop();
  if(points.length<3) return null;
  const area=points.reduce((sum,[x,y],i)=>{const [a,b]=points[(i+1)%points.length]!;return sum+x*b-a*y;},0);
  return Math.abs(area)>1 ? points : null;
}
export function projectDraftGeometry(json: unknown) {
  const source=projectRectGeometry(json);
  if(source.rooms.length) return source;
  const input=object(json);
  const scale=object(input.scale).px_per_in;
  const explicit=input.schema==='layoutai.room-outline-preview/v1'&&input.unit==='mm'&&input.origin==='outer_top_left';
  const pixels=typeof input.coordinate_system==='string'&&/^px = pixel on original [0-9]+x[0-9]+ image \(origin top-left, y down\)\./.test(input.coordinate_system)&&
    typeof scale==='number'&&Number.isFinite(scale)&&scale>0;
  if(!explicit&&!pixels) return source;
  const names=object(input.room_ids);
  const rowsToRead=explicit?rows(input.rooms,20).map(object):Object.entries(object(input.room_boundaries_px)).slice(0,20).map(([label,outline],i)=>{
    const mapping=Object.hasOwn(legacyRoomNames,label)?legacyRoomNames[label]:undefined;
    const mapped=Object.hasOwn(names,label)?names[label]:undefined;
    return {id:id(mapped)?mapped:mapping?.[0]??'preview-room-'+(i+1),type:mapping?.[1]??'room',label,outline};
  });
  const seen=new Set<string>();
  const rooms=rowsToRead.flatMap((room):OutlineRoom[]=>{
    const outline=outlinePoints(room.outline,explicit?1:25.4/(scale as number));
    if(!id(room.id)||!outline||seen.has(room.id)) return [];
    seen.add(room.id);
    return [{id:room.id,type:id(room.type)?room.type:'room',label:typeof room.label==='string'?room.label.slice(0,100):room.id,
      outline,displayOnly:true,usable:false,usable_rects:[],boundingBox:false,walls:[],doors:[],open_edges:[],obstacles:[]}];
  });
  const previewOpenings=pixels?rows(input.openings,80).flatMap(value=>{
    const opening=object(value);
    const point=(v:unknown):Point|null=>{
      if(!Array.isArray(v)||v.length!==2||!v.every(mm))return null;
      const result:Point=[v[0]!*25.4/(scale as number),v[1]!*25.4/(scale as number)];
      return result.every(n=>mm(n)&&n>=0)?result:null;
    };
    const a=point(opening.a_px),b=point(opening.b_px);
    return id(opening.id)&&a&&b&&Math.hypot(a[0]-b[0],a[1]-b[1])>0
      ?[{id:opening.id,label:typeof opening.feature==='string'?opening.feature.slice(0,160):opening.id,line:[a,b] as Line}]:[];
  }):[];
  return {rooms,thresholds:[],previewOpenings};
}
export function outlinePreviewOnly(json: unknown) {
  return projectDraftGeometry(json).rooms.some(room=>'displayOnly' in room);
}
