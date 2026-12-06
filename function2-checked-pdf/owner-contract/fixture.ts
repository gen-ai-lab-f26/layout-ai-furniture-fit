import {createCanvas} from '@napi-rs/canvas';
import {validatePlanningInput} from '../core/planning-input.ts';
import type {PlanningInput} from '../core/types.ts';
import {assembleOwnerRequest, deriveBrief, type VerifiedApartment, type Point} from './brief.ts';
import {digest} from './config.ts';

export function verifiedFixture(): VerifiedApartment {
  const canvas = createCanvas(800, 440), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 800, 440);
  ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(135, 20); ctx.lineTo(560, 20); ctx.lineTo(560, 108);
  ctx.moveTo(560, 204); ctx.lineTo(560, 290);
  ctx.lineTo(385, 290); ctx.lineTo(385, 400); ctx.lineTo(40, 400); ctx.lineTo(40, 20);
  ctx.lineTo(55, 20); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(560,20); ctx.lineTo(760,20); ctx.lineTo(760,290); ctx.lineTo(560,290); ctx.stroke();
  ctx.font = '16px sans-serif'; ctx.fillStyle = '#1f2937'; ctx.fillText('SYNTHETIC LIVING ROOM', 205, 205); ctx.fillText('HALL',640,155);
  const png = canvas.toBuffer('image/png'), sha256 = digest(png), frameId = 'synthetic-living-frame-v1';
  const polygon: Point[] = [[0,0],[6500,0],[6500,3500],[4300,3500],[4300,5000],[0,5000]];
  const walls: VerifiedApartment['rooms'][number]['walls'] = [
    {id:'north', face:'S', line:[[0,0],[6500,0]], free:[[0,200],[1200,6500]], windows:[], no_tall:[]},
    {id:'east', face:'W', line:[[6500,0],[6500,3500]], free:[[0,1100],[2300,3500]], windows:[], no_tall:[]},
    {id:'notch-horizontal', face:'N', line:[[4300,3500],[6500,3500]], free:[[4300,6500]], windows:[], no_tall:[]},
    {id:'notch-vertical', face:'W', line:[[4300,3500],[4300,5000]], free:[[3500,5000]], windows:[], no_tall:[]},
    {id:'south', face:'N', line:[[0,5000],[4300,5000]], free:[[0,4300]], windows:[], no_tall:[]},
    {id:'west', face:'E', line:[[0,0],[0,5000]], free:[[0,5000]], windows:[], no_tall:[]},
  ];
  const door: VerifiedApartment['rooms'][number]['doors'][number] = {id:'entry', line:[[200,0],[1200,0]], swing:'unknown', arcs:[]};
  const passage: typeof door = {id:'living-hall',line:[[6500,1100],[6500,2300]],swing:'none',arcs:[]};
  const opening = (d:typeof door):PlanningInput['openings'][number] =>
    ({id:d.id,label:d.id,kind:'door',a:d.line[0],b:d.line[1],traversable:true,extent:'declared'});
  const planning: PlanningInput = {
    schema: 'layoutai.stage2-planning-input/v1', id: 'synthetic-plan', label: 'Synthetic living',
    origin:{kind:'authored_fixture', note:'Synthetic fixture with exact dimensions', syntheticGeometry:true},
    source:{sha256}, frame:{id:frameId,rasterSha256:sha256,widthPx:800,heightPx:440}, frameUnit:'mm',
    scaleEvidence:{clues:[{id:'fixture-exact',kind:'authored_exact',mmPerUnit:1,relTolerance:0,verified:true,note:'fixture geometry in mm'}],notToScaleStatement:null},
    room:{id:'L1',label:'Living',polygon,boundary:{status:'closed_declared',note:'verified synthetic boundary'}},
    walls:walls.map(w=>({id:w.id,a:w.line[0],b:w.line[1]})),
    openings:[opening(door),opening(passage)],
    obstacles:[],unresolved:[],reviewFindings:[],
  };
  const hallWalls: typeof walls = [
    {id:'hall-north',face:'S',line:[[6500,0],[9000,0]],free:[[6500,9000]],windows:[],no_tall:[]},
    {id:'hall-east',face:'W',line:[[9000,0],[9000,3500]],free:[[0,3500]],windows:[],no_tall:[]},
    {id:'hall-south',face:'N',line:[[6500,3500],[9000,3500]],free:[[6500,9000]],windows:[],no_tall:[]},
    {id:'hall-west',face:'E',line:[[6500,0],[6500,3500]],free:[[0,1100],[2300,3500]],windows:[],no_tall:[]},
  ];
  const hall:PlanningInput = {
    ...planning,id:'synthetic-hall',label:'Hall',
    room:{...planning.room,id:'H1',label:'Hall',polygon:[[6500,0],[9000,0],[9000,3500],[6500,3500]]},
    walls:hallWalls.map(w=>({id:w.id,a:w.line[0],b:w.line[1]})),openings:[opening(passage)],
  };
  return {
    origin:[0,0], raw:{png,sha256,frameId,page:1}, entry_door:{room_id:'L1',door_id:'entry'},
    rooms:[{planning,planningHash:validatePlanningInput(planning).hash,type:'living',usable:true,walls,doors:[door,passage],
      open_edges:[],access_target:{rect:[2500,2000,3500,3000],approach_only:false},obstacles:[]},
      {planning:hall,planningHash:validatePlanningInput(hall).hash,type:'hallway',usable:true,walls:hallWalls,doors:[passage],
        open_edges:[],access_target:{rect:[7600,1200,8600,2200],approach_only:true,front_faces:'W'},obstacles:[]}],
  };
}

const candidate = (id: string, offset: number, gap: number) => ({
  id, summary: 'Loveseat toward the living room with a console and TV opposite it.',
  tradeoffs: 'Keeps the center open while placing the main seat against a wall.',
  items: [
    {id:'L1.sofa.1',class:'sofa',variant:'loveseat',room_id:'L1',anchor:{type:'wall',wall_id:'north',offset_mm:offset,gap_mm:gap}},
    {id:'L1.media_console.1',class:'media_console',variant:'standard',room_id:'L1',anchor:{type:'wall',wall_id:'south',offset_mm:1800,gap_mm:0}},
    {id:'L1.freestanding_tv.1',class:'freestanding_tv',variant:'tv55',room_id:'L1',anchor:{type:'mounted_on',parent:'L1.media_console.1'}},
  ], omissions:[],
});
export const fixtureReply = () => ({
  candidates:[candidate('geometry-pass', 3400, 0),
    {...candidate('door-blocked', 0, 0), items:[
      {id:'L1.sofa.1',class:'sofa',variant:'loveseat',room_id:'L1',anchor:{type:'rect',x0:350,y0:150,x1:1850,y1:1050,front_faces:'S'}},
    ]}],
  issues:[],
});
export function sampleFiles() {
  const fixture = verifiedFixture(), request = assembleOwnerRequest(fixture);
  const [original, dimensioned, brief] = request.attachments;
  return {original: original.base64, dimensioned: dimensioned.base64, brief: brief.text};
}
export const fixturePlan = () => deriveBrief(verifiedFixture());
