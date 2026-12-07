export async function providerWorkspaceRequest(command:string,body:unknown,onPhase?:(status:string)=>void,onReceipt?:(receipt:unknown)=>void) {
  const reply=await fetch('/api/function2/workspace/'+command,{method:'POST',credentials:'omit',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const requireOk=(value:{error?:string;preflight?:{findings:{detail:string}[]}})=>{
    if(value.error) throw Error([value.error,...(value.preflight?.findings.filter(f=>Boolean(f.detail)).map(f=>f.detail)??[])].join(' '));
  };
  if(!reply.headers.get('content-type')?.includes('application/x-ndjson')) {
    if(!reply.headers.get('content-type')?.includes('application/json')) throw Error('The local provider workspace is unavailable.');
    const result=await reply.json();requireOk(result);
    if(!reply.ok)throw Error('The local request failed.');
    return result;
  }
  if(!reply.body)throw Error('The local provider response was empty.');
  const reader=reply.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='',result;
  try {
    for(;;){
      const next=await reader.read();if(next.done)break;
      buffer+=next.value;
      for(let end=buffer.indexOf('\n');end>=0;end=buffer.indexOf('\n')){
        const event=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
        if(event.receipt)onReceipt?.(event.receipt);
        requireOk(event);
        if(event.phase)onPhase?.(event.phase);
        if(event.result)result=event.result;
      }
    }
  } finally {await reader.cancel();}
  if(!result)throw Error('Generation ended without a verified result.');
  return result;
}

export async function fictionalProviderControl() {
  const reply=await fetch('/api/function2/workspace/control',{credentials:'omit',cache:'no-store'});
  if(!reply.ok || !reply.headers.get('content-type')?.includes('application/json')) throw Error('The fictional control is unavailable.');
  return await reply.json() as {original:string;dimensioned:string;brief:string};
}
