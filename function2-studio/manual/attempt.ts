import {exchangeOnce,ProviderResponseLimit,ProviderTimeout,type ProviderPayload,type Transport} from './transport.ts';

const finishReasons=['stop','length','content_filter','tool_calls','insufficient_system_resource','aborted'] as const;
const outcomes={
  completed:'Provider response ready.',
  truncated:'DeepSeek stopped at an output or context limit. No partial layout was loaded.',
  empty_output:'DeepSeek returned no proposal text.',
  malformed_json:'DeepSeek returned malformed proposal JSON. No layout was loaded.',
  malformed_envelope:'DeepSeek returned an unreadable response.',
  incomplete:'DeepSeek did not report a completed response. No layout was loaded.',
  timeout:'The local provider deadline elapsed. No automatic retry was made.',
  http_error:'DeepSeek returned an HTTP error.',
  transport_error:'The connection to DeepSeek failed.',
  response_limit:'The provider response exceeded the local size limit.',
} as const;
type Outcome=keyof typeof outcomes;
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'?value as Record<string,unknown>:{};
const count=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;

export async function runProviderAttempt(transport:Transport,payload:ProviderPayload,timeoutMs:number,origin:'stub'|'deepseek') {
  const startedAt=new Date().toISOString(), start=performance.now();
  let outcome:Outcome='transport_error', content:string|undefined;
  let httpStatus:number|null=null, finishReason:typeof finishReasons[number]|null=null;
  let providerModel:string|null=null, outputPresent:boolean|null=null, outputBytes:number|null=null;
  let usage:{promptTokens:number|null;completionTokens:number|null;totalTokens:number|null;reasoningTokens:number|null}|null=null;
  try {
    const raw=await exchangeOnce(transport,payload,timeoutMs,{
      status(status){if(Number.isInteger(status)&&status>=100&&status<=599)httpStatus=status;},
      envelope(value){
        const envelope=record(value);
        const choice=record(Array.isArray(envelope.choices)?envelope.choices[0]:undefined);
        finishReason=finishReasons.find(reason=>reason===choice.finish_reason)??null;
        providerModel=['deepseek-flash','deepseek-v4-flash','deepseek-v4-pro'].find(model=>model===envelope.model)??null;
        const text=record(choice.message).content;
        outputPresent=typeof text==='string'&&text.trim().length>0;
        outputBytes=typeof text==='string'?Buffer.byteLength(text):0;
        const tokens=record(envelope.usage);
        const counts={promptTokens:count(tokens.prompt_tokens),completionTokens:count(tokens.completion_tokens),
          totalTokens:count(tokens.total_tokens),reasoningTokens:count(record(tokens.completion_tokens_details).reasoning_tokens)};
        if(Object.values(counts).some(n=>n!==null))usage=counts;
      },
    });
    if(!raw.trim())outcome='empty_output';
    else if(Buffer.byteLength(raw)>256_000)outcome='response_limit';
    else {
      try { JSON.parse(raw); content=raw; outcome='completed'; }
      catch {outcome='malformed_json';}
    }
  } catch(error) {
    if(finishReason==='length')outcome='truncated';
    else if(finishReason==='stop'&&outputPresent===false)outcome='empty_output';
    else if(outputPresent!==null)outcome='incomplete';
    else if(error instanceof ProviderResponseLimit)outcome='response_limit';
    else if(error instanceof ProviderTimeout)outcome='timeout';
    else if(httpStatus!==null&&httpStatus>=300)outcome='http_error';
    else if(error instanceof SyntaxError)outcome='malformed_envelope';
  }
  return {content,message:outcomes[outcome],receipt:{
    schema:'layoutai.function2-run-receipt/v1',origin,outcome,model:payload.model,providerModel,
    thinking:payload.thinking.type==='enabled',reasoningEffort:payload.reasoning_effort??null,
    maxTokens:payload.max_tokens,startedAt,elapsedMs:Math.round(performance.now()-start),timeoutMs,
    httpStatus,finishReason,outputPresent,outputBytes,usage,
  }};
}
