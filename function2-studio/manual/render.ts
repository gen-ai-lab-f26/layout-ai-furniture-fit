import {PDFDocument, type CanvasRenderingContext2D} from '@napi-rs/canvas';
import type {PlanBrief, Rect} from '../owner-contract/brief.ts';
import type {evaluateOwnerResponse} from '../owner-contract/evaluate.ts';

type Layout = ReturnType<typeof evaluateOwnerResponse>['showable'][number];
function wrap(ctx: CanvasRenderingContext2D, label: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const char of label.replace(/\s+/g,' ').trim()) {
    if (ctx.measureText(line+char).width <= width) { line += char; continue; }
    const split = line.lastIndexOf(' ');
    if (split > 0) { lines.push(line.slice(0,split)); line = line.slice(split+1)+char; }
    else { lines.push(line); line = char; }
  }
  if (line) lines.push(line);
  return lines;
}

export function renderAcceptedPdf(brief: PlanBrief, accepted: readonly Layout[], provenance?:string) {
  if (!accepted.length) return null;
  const pdf = new PDFDocument({title:'Layout.ai · Function 2',creator:'Layout.ai'});
  const floor = brief.rooms.flatMap(r=>r.usable_rects);
  const width = Math.max(...floor.map(r=>r[2])), height = Math.max(...floor.map(r=>r[3]));
  const k = Math.min(666/width, 362/height);
  const x = 62, y = 108;
  for (const [index, layout] of accepted.entries()) {
    const ctx = pdf.beginPage(792,612);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,792,612);
    ctx.fillStyle = '#17253b'; ctx.font = 'bold 22px sans-serif'; ctx.fillText(`Layout ${index+1}  /  ${layout.id}`,48,52,696);
    ctx.font = '11px sans-serif'; ctx.fillText(provenance ? `Layout.ai · ${provenance} · Millimetre geometry` : 'Layout.ai · Function 2   •   Millimetre geometry, uniform drawing scale',48,74);
    const fill = ([a,b,c,d]:Rect,color:string,stroke?:string) => {
      ctx.fillStyle=color; ctx.fillRect(x+a*k,y+b*k,(c-a)*k,(d-b)*k);
      if (stroke) {ctx.strokeStyle=stroke;ctx.strokeRect(x+a*k,y+b*k,(c-a)*k,(d-b)*k);}
    };
    for (const throat of brief.thresholds??[]) {
      fill(throat.rect,'#dcecef');
      for (const solid of throat.solids) fill(solid.rect,'#ced6e2');
    }
    for (const room of brief.rooms) {
      room.usable_rects.forEach(r=>fill(r,'#eef3fa'));
      for (const o of room.obstacles) fill(o.rect,'#ced6e2');
      ctx.strokeStyle = '#34455c'; ctx.lineWidth=1;
      for (const wall of room.walls) {
        const [[a,b],[c,d]]=wall.line;
        ctx.beginPath();ctx.moveTo(x+a*k,y+b*k);ctx.lineTo(x+c*k,y+d*k);ctx.stroke();
      }
      const [a,b] = room.access_target.rect;
      ctx.fillStyle='#394f6b';ctx.font='9px sans-serif';ctx.fillText(`${room.id} · ${room.type}`,x+a*k,y+b*k+8,100);
    }
    // Draw the openings over the wall lines so the PDF depicts traversable connections.
    ctx.strokeStyle='#397c8a'; ctx.lineWidth=2.5;
    for (const room of brief.rooms) for (const line of [...room.doors.map(d=>d.line),...room.open_edges]) {
      const [[a,b],[c,d]]=line;
      ctx.beginPath(); ctx.moveTo(x+a*k,y+b*k); ctx.lineTo(x+c*k,y+d*k); ctx.stroke();
    }
    ctx.font='9px sans-serif';
    for (const item of layout.items) {
      if (!item.rect) continue;
      fill(item.rect,'#b2decc','#35795e');
      const [a,b,c] = item.rect;
      ctx.fillStyle='#192e2a';
      const mounted = layout.items.find(i=>!i.rect && i.parent===item.id);
      ctx.fillText(`${item.variant}${mounted ? ' + '+mounted.variant : ''}`,x+a*k+3,y+b*k+10,Math.max(1,(c-a)*k-6));
    }
    const barMm = Math.min(1000, 10**Math.floor(Math.log10(width/3))), by = 483;
    ctx.fillStyle='#263d53';ctx.fillRect(x,by,barMm*k,2);ctx.fillText(`${barMm} mm`,x+barMm*k+7,by+4);
    ctx.fillStyle='#397c8a'; ctx.fillRect(570,by,17,2); ctx.fillText('Declared opening',593,by+4);
    ctx.font='11px sans-serif';
    wrap(ctx,`Tradeoffs · ${layout.tradeoffs}`,696).slice(0,4).forEach((line,i)=>ctx.fillText(line,48,516+i*13));
    ctx.fillStyle='#59687a';ctx.font='9px sans-serif';
    ctx.fillText('Based on supplied mm geometry · Supported checks passed · Unranked',48,586);
    ctx.fillText(`${index+1} / ${accepted.length}`,718,586);
    pdf.endPage();
  }
  return pdf.close();
}
