import {area, type Diagnostic, type Front, type PlanBrief, type Rect} from './brief.ts';
import {checkBedroom, type WallBacks} from './bedroom.ts';
import type {ResolvedItem} from './evaluate.ts';

const direction:Record<Front,[number,number]>={N:[0,-1],E:[1,0],S:[0,1],W:[-1,0]};
const distanceBetween = (a:Rect,b:Rect) =>
  Math.hypot(Math.max(0,b[0]-a[2],a[0]-b[2]),Math.max(0,b[1]-a[3],a[1]-b[3]));
const center = ([x,y,a,b]:Rect):[number,number] => [(x+a)/2,(y+b)/2];

export function checkSupportedLayout(brief:PlanBrief, items:ResolvedItem[], wallBacked:WallBacks, livingTypes:Set<string>, bedroomTypes:Set<string>, noFurnitureTypes:Set<string>) {
  const diagnostics:Diagnostic[]=[];
  const findings:string[]=[];
  const useSides = new Map<string,Front[]>();
  for (const room of brief.rooms) {
    const placed=items.filter(i=>i.roomId===room.id);
    if (!room.usable || noFurnitureTypes.has(room.type)) continue;
    if (room.walls.some(w=>w.windows.length || w.no_tall.length) || room.obstacles.some(o=>o.kind==='window_strip')) {
      diagnostics.push({code:'layout_window_scope_unsupported',detail:`${room.id}: window frontage and operation evidence are outside the supported layout scope.`});
      continue;
    }
    if (bedroomTypes.has(room.type)) {
      const checked=checkBedroom(brief,room,items,wallBacked);
      diagnostics.push(...checked.diagnostics);
      findings.push(...checked.findings);
      for (const [id,sides] of checked.useSides) useSides.set(id,sides);
      continue;
    }
    const sofa=placed.find(i=>i.class==='sofa'), consoleItem=placed.find(i=>i.class==='media_console');
    if (!livingTypes.has(room.type) || !sofa?.rect || !sofa.front || placed.some(i=>
      (i.class==='sofa' || i.class==='media_console') ? !i.rect || !wallBacked.has(i.id) :
      i.class!=='freestanding_tv' || i.rect!==null || i.parent!==consoleItem?.id)) {
      diagnostics.push({code:'layout_scope_unsupported',detail:`${room.id}: supported furnishings are a back-to-wall sofa, an optional back-to-wall media console, and an optional mounted TV. Other furniture and their use-side, chair or parent geometry require further checks.`});
      continue;
    }
    const net=room.usable_rects.reduce((sum,r)=>sum+area(r),0)-room.obstacles.filter(o=>o.kind==='fixture').reduce((s,o)=>s+area(o.rect),0);
    if (net<=0) {
      diagnostics.push({code:'layout_coverage_unverified',detail:`${room.id}: fixture area leaves no computable net floor area.`});
      continue;
    }
    const coverage=placed.reduce((sum,i)=>sum+(i.rect ? area(i.rect) : 0),0)/net;
    findings.push(`${room.id}: furniture coverage ${(coverage*100).toFixed(1)}% (${coverage<=.35 ? 'within' : 'above'} the living ok band).`);
    if (consoleItem?.rect && consoleItem.front) {
      const [sx,sy]=center(sofa.rect), [tx,ty]=center(consoleItem.rect), [dx,dy]=direction[sofa.front];
      const [cx,cy]=direction[consoleItem.front], a=tx-sx,b=ty-sy,distance=Math.hypot(a,b);
      const threshold=Math.cos(15*Math.PI/180);
      const faces=distance>0 && (a*dx+b*dy)/distance>=threshold;
      const consoleFaces=distance>0 && (-a*cx-b*cy)/distance>=threshold;
      const gap=distanceBetween(sofa.rect,consoleItem.rect);
      findings.push(`${room.id}: sofa facing console ${faces ? 'passes' : 'missed (-3)'}; console relation ${consoleFaces && gap>=2100 && gap<=3000 ? 'within' : 'outside'} the catalog angle and distance band.`);
    }
  }
  findings.push('Chair posture and pull-out: not applicable (no chairs). Supported companions are checked for nightstand headboard placement and mounted TV parent fit. Soft findings are partial and layouts are unranked.');
  return {diagnostics,findings,useSides};
}
