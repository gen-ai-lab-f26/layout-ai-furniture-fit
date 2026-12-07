import {createCanvas} from '@napi-rs/canvas';

export function authoredUpload() {
  const plan={
    schema:'layoutai.function2-plan-brief/v1',unit:'mm',origin:'outer_top_left',
    entry_door:{room_id:'QA-WEST',door_id:'qa-entry'}, route_notes:[],notes:['Authored integration control.'],
    rooms:[
      {
        id:'QA-WEST',type:'living',usable:true,area_m2:24.08,usable_rects:[[0,0,5600,4300]],
        access_target:{rect:[2000,1800,3000,2800],approach_only:false},obstacles:[],open_edges:[],
        walls:[
          wall('north','S',[[0,0],[5600,0]],[[0,300],[1400,5600]]),
          wall('east','W',[[5600,0],[5600,4300]],[[0,900],[1950,4300]]),
          wall('south','N',[[0,4300],[5600,4300]],[[0,5600]]),wall('west','E',[[0,0],[0,4300]],[[0,4300]]),
        ],doors:[door('qa-entry',[[300,0],[1400,0]]),door('qa-inner',[[5600,900],[5600,1950]])],
      },
      {
        id:'QA-EAST',type:'hallway',usable:false,area_m2:4.18,usable_rects:[[5600,0,7500,2200]],
        access_target:{rect:[6250,1050,7250,2050],approach_only:false},obstacles:[],open_edges:[],
        walls:[wall('hall-north','S',[[5600,0],[7500,0]],[[5600,7500]]),
          wall('hall-east','W',[[7500,0],[7500,2200]],[[0,2200]]),wall('hall-south','N',[[5600,2200],[7500,2200]],[[5600,7500]]),
          wall('hall-west','E',[[5600,0],[5600,2200]],[[0,900],[1950,2200]])], doors:[door('qa-inner',[[5600,900],[5600,1950]])],
      },
    ],
  };
  const views=[false,true].map(dim=>{
    const sheet=createCanvas(820,570),c=sheet.getContext('2d'), k=.093, x=55, y=85;
    c.fillStyle='#fbfcfc';c.fillRect(0,0,sheet.width,sheet.height);
    c.fillStyle='#213e48';c.font='bold 20px sans-serif';c.fillText('Fictional Function 2 API control',55,42);
    c.font='13px sans-serif';c.fillText(dim?'Dimensioned view · millimetres':'Original view · authored drawing',55,65);
    for(const room of plan.rooms){
      for(const [a,b,d,e] of room.usable_rects as [number,number,number,number][]){
        c.fillStyle='#e9f1f4';c.fillRect(x+a*k,y+b*k,(d-a)*k,(e-b)*k);
      }
      for(const [lines,color] of [[room.walls,'#243e49'],[room.doors,'#65a1ae']] as const){
        c.strokeStyle=color;c.lineWidth=3;
        for(const o of lines){const [a,b]=o.line;c.beginPath();c.moveTo(x+a![0]!*k,y+a![1]!*k);c.lineTo(x+b![0]!*k,y+b![1]!*k);c.stroke();}
      }
    }
    c.fillStyle='#213e48';c.font='16px sans-serif';c.fillText('Living',160,260);c.fillText('Hall',610,175);
    if(dim){c.font='14px sans-serif';c.fillText('5600 × 4300 mm',160,283);c.fillText('1900 × 2200 mm',610,198);c.fillText('Clear internal aperture: 1050 mm',78,515);}
    c.font='12px sans-serif';c.fillText('Authored geometry only · no customer, address or private data',55,549);
    return sheet.toBuffer('image/png').toString('base64');
  });
  return {original:views[0]!,dimensioned:views[1]!,sameFrame:true,brief:JSON.stringify(plan)};
}
const wall=(id:string,face:string,line:number[][],free:number[][])=>({id,face,line,free,windows:[],no_tall:[]});
const door=(id:string,line:number[][])=>({id,line,swing:'none',arcs:[]});
