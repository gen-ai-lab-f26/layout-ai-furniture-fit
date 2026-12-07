import {request} from 'node:https';
import {loadOwnerContract} from '../owner-contract/config.ts';
import type {validateManual} from './input.ts';

export const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
export const DEEPSEEK_MODEL = 'deepseek-flash';
export type ThinkingMode = boolean | 'low' | 'high-128k';

export function generationCondition(mode:ThinkingMode) {
  return {
    thinking:mode!==false,
    reasoningEffort:mode==='low'?'low' as const:mode?'high' as const:null,
    maxTokens:mode==='low'||mode==='high-128k'?128_000:mode?65_000:12_000,
  };
}

export function buildDeepSeekPayload(input: Pick<Awaited<ReturnType<typeof validateManual>>, 'original'|'dimensioned'> & {brief: unknown}, config = loadOwnerContract(), rawBrief?: string, mode:ThinkingMode = false) {
  const condition=generationCondition(mode);
  const picture = (image: typeof input.original) => ({
    type:'image_url', image_url:{url:`data:${image.mediaType};base64,${image.base64}`,detail:'high'},
  });
  return {
    model: DEEPSEEK_MODEL, response_format:{type:'json_object'}, thinking:{type:condition.thinking?'enabled':'disabled'},
    ...(condition.reasoningEffort?{reasoning_effort:condition.reasoningEffort}:{}), max_tokens:condition.maxTokens,
    messages:[
      {role:'system', content:config.prompt},
      {role:'user', content:[
        {type:'text',text:'1_raw_floor_plan.png — visual reference only.'}, picture(input.original),
        {type:'text',text:'2_dimensioned_floor_plan.png — visual reference only.'}, picture(input.dimensioned),
        {type:'text',text:`3_plan_brief.json\n${rawBrief ?? JSON.stringify(input.brief)}`},
        {type:'text',text:`4_furniture_library.json\n${config.libraryJson}`},
      ]},
    ],
  };
}
export type ProviderPayload = ReturnType<typeof buildDeepSeekPayload>;
export type Transport = (payload: ProviderPayload, signal: AbortSignal, onStatus?: (status: number) => void) => Promise<unknown>;
export function providerEnvelopeLimit(payload:ProviderPayload) {
  return payload.thinking.type==='enabled' && payload.max_tokens===128_000 ? 2_000_000 : 1_000_000;
}
export function liveTransport(exchange: typeof fetch = fetch): Transport {
  return async (payload, signal, onStatus) => {
    const byteLimit=providerEnvelopeLimit(payload);
    const key = process.env.LAYOUTAI_CLASS_DEEPSEEK_KEY?.trim();
    if (!key || !/^[!-~]+$/.test(key)) throw Error('The server-side Function 2 trial credential is unavailable.');
    // Native HTTPS leaves the long wait for response headers under exchangeOnce's deadline.
    if (payload.thinking.type === 'enabled' && exchange === fetch) {
      return new Promise((resolve,reject)=>{
        const outgoing=request(DEEPSEEK_ENDPOINT,{
          method:'POST',signal,headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
        },reply=>{
          if(reply.statusCode!==undefined)onStatus?.(reply.statusCode);
          if(reply.statusCode!==200){
            reply.destroy();reject(Error(`DeepSeek returned HTTP ${reply.statusCode}.`));return;
          }
          const chunks:Buffer[]=[];
          let received=0;
          reply.on('error',reject);
          reply.on('data',(part:Buffer)=>{
            received+=part.length;
            if(received>byteLimit){reply.destroy(new ProviderResponseLimit());return;}
            chunks.push(part);
          });
          reply.on('end',()=>{
            try {resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}
            catch(error){reject(error);}
          });
        });
        outgoing.on('error',reject);
        outgoing.end(JSON.stringify(payload));
      });
    }
    const reply = await exchange(DEEPSEEK_ENDPOINT, {
      method:'POST', redirect:'error', signal,
      headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'}, body:JSON.stringify(payload),
    });
    onStatus?.(reply.status);
    if (!reply.ok) throw Error(`DeepSeek returned HTTP ${reply.status}.`);
    if (!reply.body) throw Error('DeepSeek returned an empty body.');
    const reader = reply.body.getReader(), chunks:Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      received += part.value.length;
      if (received > byteLimit) { await reader.cancel(); throw new ProviderResponseLimit(); }
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  };
}

export class ProviderResponseLimit extends Error {
  constructor() {super('DeepSeek response exceeds the local limit.');}
}
export class ProviderTimeout extends Error {
  constructor() {super('provider_timeout');}
}
export async function exchangeOnce(transport: Transport, payload: ProviderPayload, timeoutMs: number,
  observe?: {status:(status:number)=>void; envelope:(envelope:unknown)=>void}) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const envelope = await Promise.race([
      observe ? transport(payload, controller.signal, observe.status) : transport(payload, controller.signal),
      new Promise<never>((_,reject) => {
        timer = setTimeout(() => { reject(new ProviderTimeout()); controller.abort(); }, timeoutMs);
      }),
    ]);
    observe?.envelope(envelope);
    const choice = (envelope as {choices?: {finish_reason?:string; message?:{content?:unknown}}[]} | null)?.choices?.[0];
    if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string')
      throw Error('Provider response was incomplete or lacked proposal JSON.');
    return choice.message.content;
  } finally { clearTimeout(timer); }
}
