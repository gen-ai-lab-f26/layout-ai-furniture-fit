import {createCanvas, loadImage, PDFDocument, type SKRSContext2D} from '@napi-rs/canvas';
import {validatePlanningInput} from '../core/planning-input.ts';
import type {PlanningInput} from '../core/types.ts';
import {assembleOwnerRequest, deriveBrief, type Point, type VerifiedApartment} from './brief.ts';
import {digest} from './config.ts';
import {fixtureReply, verifiedFixture} from './fixture.ts';

type Line = [Point,Point];
type Wall = VerifiedApartment['rooms'][number]['walls'][number];
const opening:Line=[[9000,1100],[9000,2300]];
const wall=(id:string,face:Wall['face'],line:Line):Wall=>{
  const axis=line[0][0]===line[1][0] ? 1 : 0;
  return {id,face,line,free:[[line[0][axis],line[1][axis]]],windows:[],no_tall:[]};
};

export function bedroomFixture(): VerifiedApartment {
  const old=verifiedFixture();
  const canvas=createCanvas(1090,440), ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,1090,440);
  ctx.strokeStyle='#20364b';ctx.lineWidth=2;
  ctx.font='14px sans-serif';ctx.fillStyle='#20364b';
  const hall=old.rooms[1]!;
  hall.walls=hall.walls.filter(w=>w.id!=='hall-east').concat([
    wall('hall-east-upper','W',[[9000,0],[9000,1100]]),
    wall('hall-east-lower','W',[[9000,2300],[9000,3500]]),
  ]);
  hall.open_edges=[opening];
  hall.access_target={rect:[7500,2450,8500,3350],approach_only:false};
  const bedroomWalls=[
    wall('bed-north','S',[[9000,0],[13500,0]]), wall('bed-east','W',[[13500,0],[13500,4000]]),
    wall('bed-south','N',[[9000,4000],[13500,4000]]), wall('bed-west-upper','E',[[9000,0],[9000,1100]]),
    wall('bed-west-lower','E',[[9000,2300],[9000,4000]]),
  ];
  const bedroom:PlanningInput={
    ...hall.planning,id:'synthetic-bedroom',label:'Bedroom',
    room:{...hall.planning.room,id:'B1',label:'Bedroom',polygon:[[9000,0],[13500,0],[13500,4000],[9000,4000]]},
    openings:[],
  };
  const rooms:VerifiedApartment['rooms']=[...old.rooms,{
    planning:bedroom,planningHash:'',type:'bedroom',usable:true,walls:bedroomWalls,doors:[],open_edges:[opening],
    access_target:{rect:[10400,2500,11400,3350],approach_only:false},obstacles:[],
  }];
  const line=([[x,y],[a,b]]:Line)=>{
    ctx.beginPath();ctx.moveTo(28+x*.075,27+y*.075);ctx.lineTo(28+a*.075,27+b*.075);ctx.stroke();
  };
  for (const room of rooms) for (const w of room.walls) {
    const along=w.line[0][0]===w.line[1][0] ? 1 : 0;
    // In this authored fixture free spans coincide with solid drawn faces.
    for (const [lo,hi] of w.free) {
      const a=[...w.line[0]] as Point, b=[...w.line[1]] as Point;
      a[along]=lo;b[along]=hi;line([a,b]);
    }
  }
  ctx.fillText('SYNTHETIC LIVING ROOM',220,212);
  ctx.fillText('HALL',585,220);
  ctx.fillText('BEDROOM',820,234);
  const png=canvas.toBuffer('image/png'), sha256=digest(png), frameId='synthetic-living-bedroom-v1';
  for (const room of rooms) {
    room.planning={...room.planning,source:{sha256},frame:{id:frameId,rasterSha256:sha256,widthPx:canvas.width,heightPx:canvas.height},
      walls:room.walls.map(w=>({id:w.id,a:w.line[0],b:w.line[1]}))};
    room.planningHash=validatePlanningInput(room.planning).hash;
  }
  return {...old,raw:{png,sha256,frameId,page:1},rooms};
}

const item=(id:string, variant:string, wall_id:string, offset_mm:number, parent?:string)=>{
  const entry=id.split('.')[1]!;
  return {id,class:entry,variant,room_id:'B1',...(parent ? {parent} : {}),anchor:{type:'wall',wall_id,offset_mm,gap_mm:0}};
};

export function bedroomFixtureReply() {
  const base=fixtureReply().candidates[0]!;
  const bedroom=(shift:number)=>[
    item('B1.bed.1','queen','bed-north',1550+shift),
    item('B1.nightstand.1','standard','bed-north',1000+shift,'B1.bed.1'),
    item('B1.desk.1','standard','bed-south',400),
    item('B1.wardrobe.1','sliding_wide','bed-east',1100),
  ];
  return {candidates:[
    {...base,id:'bedroom-pass',summary:'Living, hall and bedroom with a queen bed and sliding wardrobe.',
      tradeoffs:'Keeps both bed sides reachable and reserves sliding-door operation space.',items:[...base.items,...bedroom(0)]},
    {...base,id:'bedroom-blocked',summary:'The bed shifts toward the wardrobe.',
      tradeoffs:'The shift opens the west side but pinches the wardrobe access.',items:[...base.items,...bedroom(500)]},
  ],issues:[]};
}

export const bedroomPlan=()=>deriveBrief(bedroomFixture());
async function samplePdf(pngBase64:string) {
  const img=await loadImage(Buffer.from(pngBase64,'base64'));
  const doc=new PDFDocument();
  const ctx=doc.beginPage(img.width,img.height) as SKRSContext2D;
  ctx.drawImage(img,0,0);doc.endPage();
  return doc.close().toString('base64');
}

export async function bedroomSampleFiles() {
  const {attachments:[original,dimensioned,brief]}=assembleOwnerRequest(bedroomFixture());
  return {original:await samplePdf(original.base64),dimensioned:await samplePdf(dimensioned.base64),brief:brief.text};
}
