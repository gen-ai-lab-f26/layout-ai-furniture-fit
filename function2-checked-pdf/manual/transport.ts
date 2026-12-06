import {loadOwnerContract} from '../owner-contract/config.ts';
import type {validateManual} from './input.ts';

export const DEEPSEEK_MODEL = 'deepseek-flash';
export function buildDeepSeekPayload(input: Awaited<ReturnType<typeof validateManual>>, config = loadOwnerContract()) {
  const picture = (image: typeof input.original) => ({
    type:'image_url', image_url:{url:`data:${image.mediaType};base64,${image.base64}`,detail:'high'},
  });
  return {
    model: DEEPSEEK_MODEL, response_format:{type:'json_object'}, thinking:{type:'disabled'}, max_tokens:12000,
    messages:[
      {role:'system', content:config.prompt},
      {role:'user', content:[
        {type:'text',text:'1_raw_floor_plan.png — visual reference only.'}, picture(input.original),
        {type:'text',text:'2_dimensioned_floor_plan.png — visual reference only.'}, picture(input.dimensioned),
        {type:'text',text:`3_plan_brief.json\n${JSON.stringify(input.brief)}`},
        {type:'text',text:`4_furniture_library.json\n${config.libraryJson}`},
      ]},
    ],
  };
}
export type ProviderPayload = ReturnType<typeof buildDeepSeekPayload>;
export type Transport = (payload: ProviderPayload, signal: AbortSignal) => Promise<unknown>;
export async function exchangeOnce(transport: Transport, payload: ProviderPayload, timeoutMs: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const envelope = await Promise.race([
      transport(payload, controller.signal),
      new Promise<never>((_,reject) => {
        timer = setTimeout(() => { reject(Error('provider_timeout')); controller.abort(); }, timeoutMs);
      }),
    ]);
    const choice = (envelope as {choices?: {finish_reason?:string; message?:{content?:unknown}}[]} | null)?.choices?.[0];
    if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string')
      throw Error('Provider response was incomplete or lacked proposal JSON.');
    return choice.message.content;
  } finally { clearTimeout(timer); }
}
