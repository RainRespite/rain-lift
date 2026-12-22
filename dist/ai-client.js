export const AI_SETTINGS_KEY='rainlift.ai.settings.v1';
export const AI_CHAT_KEY='rainlift.ai.chat.v1';
export const AI_BASE='https://dashscope.aliyuncs.com/compatible-mode/v1';
export const AI_KEY_MAX=512;
export const AI_CHAT_LIMIT=40;
export const AI_MODELS=[
 {id:'qwen-flash',label:'Qwen Flash · 快而省（默认）'},
 {id:'qwen-plus',label:'Qwen Plus · 更强'}
];

export class AIError extends Error{
 constructor(message,status=0,code=''){
  super(message);this.name='AIError';this.status=status;this.code=code;
 }
}

export const maskKey=key=>{
 const text=String(key??'');
 return text.length<=8?'已保存':text.slice(0,3)+'…'+text.slice(-4);
};

export function readAISettings(storage){
 try{
  const raw=storage.getItem(AI_SETTINGS_KEY);
  if(!raw)return null;
  const value=JSON.parse(raw);
  if(typeof value?.apiKey!=='string'||!value.apiKey.trim()||value.apiKey.length>AI_KEY_MAX)return null;
  return {
   apiKey:value.apiKey.trim(),
   model:typeof value.model==='string'&&value.model.trim()?value.model.trim().slice(0,80):AI_MODELS[0].id,
   consentAt:typeof value.consentAt==='string'&&Number.isFinite(Date.parse(value.consentAt))?value.consentAt:null,
   dayConsentAt:typeof value.dayConsentAt==='string'&&Number.isFinite(Date.parse(value.dayConsentAt))?value.dayConsentAt:null,
   goal:['hypertrophy','strength','mixed'].includes(value.goal)?value.goal:'hypertrophy'
  };
 }catch{return null;}
}

export function writeAISettings(storage,settings){
 const apiKey=String(settings?.apiKey??'').trim();
 if(!apiKey||apiKey.length>AI_KEY_MAX)throw Error('API Key 为空或过长');
 const model=String(settings?.model??AI_MODELS[0].id).trim().slice(0,80)||AI_MODELS[0].id;
 const consentAt=typeof settings?.consentAt==='string'?settings.consentAt:null;
 const dayConsentAt=typeof settings?.dayConsentAt==='string'?settings.dayConsentAt:null;
 const goal=['hypertrophy','strength','mixed'].includes(settings?.goal)?settings.goal:'hypertrophy';
 storage.setItem(AI_SETTINGS_KEY,JSON.stringify({apiKey,model,consentAt,dayConsentAt,goal}));
}

export function clearAISettings(storage){
 storage.removeItem(AI_SETTINGS_KEY);
 storage.removeItem(AI_CHAT_KEY);
}

export function readAIChat(storage){
 try{
  const value=JSON.parse(storage.getItem(AI_CHAT_KEY)??'null');
  if(!Array.isArray(value))return [];
  return value.map(item=>({
   role:item?.role,content:typeof item?.content==='string'?item.content.slice(0,20000):'',
   at:Number.isFinite(item?.at)?item.at:0,kind:typeof item?.kind==='string'?item.kind:'chat'
  })).filter(item=>(item.role==='user'||item.role==='assistant')&&item.content.trim()).slice(-AI_CHAT_LIMIT);
 }catch{return [];}
}

export function writeAIChat(storage,list){
 try{storage.setItem(AI_CHAT_KEY,JSON.stringify(Array.isArray(list)?list.slice(-AI_CHAT_LIMIT):[]));}catch{/* Chat is a convenience copy; quota failure must not break training. */}
}

const parseJSON=value=>{try{return JSON.parse(value);}catch{return null;}};

export function createSSEParser(onData){
 let buffer='';
 const line=raw=>{
  const text=raw.replace(/\r$/,'');
  if(!text.startsWith('data:'))return;
  const data=text.slice(5).trim();
  if(data)onData(data);
 };
 return {
  push(chunk){buffer+=chunk;let at;while((at=buffer.indexOf('\n'))>=0){line(buffer.slice(0,at));buffer=buffer.slice(at+1);}},
  flush(){if(buffer.trim())line(buffer);buffer='';}
 };
}

export function aiErrorMessage(status,body,apiKey=''){
 const known={400:'请求参数或模型名有误',401:'API Key 无效，或 Key 与北京地域不匹配',403:'这个 Key 没有权限，或账户未开通、欠费',404:'模型或接口不存在',429:'请求过多或额度已用完',500:'百炼服务异常',503:'百炼繁忙'};
 let detail='';
 const json=parseJSON(typeof body==='string'?body:'');
 detail=json?.error?.message??json?.message??json?.error?.code??(typeof body==='string'?body.slice(0,200):'');
 detail=String(detail).replace(/sk-[A-Za-z0-9_-]{6,}/g,'sk-***');
 const key=String(apiKey??'').trim();
 if(key.length>=8)detail=detail.split(key).join('sk-***');
 return `${known[status]??'AI 请求失败'}（HTTP ${status}）${detail?'：'+detail:''}`;
}

export async function streamChat({apiKey,model,messages,signal=null,onDelta=null,fetchImpl=globalThis.fetch,baseURL=AI_BASE,maxTokens=1600,timeoutMs=120000}){
 if(typeof apiKey!=='string'||!apiKey.trim())throw new AIError('请先填写 API Key',0,'missing_key');
 if(!Array.isArray(messages)||!messages.length)throw new AIError('发送内容为空',0,'empty');
 if(typeof fetchImpl!=='function')throw new AIError('当前浏览器不支持联网请求',0,'no_fetch');
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort('timeout'),timeoutMs);
 const forward=()=>controller.abort(signal?.reason);
 if(signal){if(signal.aborted)forward();else signal.addEventListener('abort',forward,{once:true});}
 try{
  const response=await fetchImpl(baseURL+'/chat/completions',{
   method:'POST',
   headers:{'content-type':'application/json',authorization:'Bearer '+apiKey.trim()},
   body:JSON.stringify({model,messages,stream:true,temperature:0.3,max_tokens:maxTokens,enable_thinking:false}),
   signal:controller.signal
  });
  if(!response.ok){
   let body='';try{body=await response.text();}catch{}
   throw new AIError(aiErrorMessage(response.status,body,apiKey),response.status);
  }
  if(!response.body?.getReader){
   const raw=await response.text().catch(()=> '');
   const json=parseJSON(raw),text=json?.choices?.[0]?.message?.content;
   if(typeof text!=='string'||!text.trim())throw new AIError('AI 没有返回内容，请重试。',0,'empty_response');
   onDelta?.(text);
   return {text,usage:json?.usage??null};
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let text='',usage=null;
  const parser=createSSEParser(data=>{
   if(data==='[DONE]')return;
   const json=parseJSON(data);
   if(!json)return;
   if(json.usage)usage=json.usage;
   const delta=json.choices?.[0]?.delta?.content;
   if(typeof delta==='string'&&delta){text+=delta;onDelta?.(delta);}
  });
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   parser.push(decoder.decode(value,{stream:true}));
  }
  parser.push(decoder.decode());parser.flush();
  if(!text.trim())throw new AIError('AI 没有返回内容，请重试。',0,'empty_response');
  return {text,usage};
 }catch(error){
  if(error instanceof AIError)throw error;
  if(error?.name==='AbortError'||controller.signal.aborted)throw new AIError('请求已中断。',0,'aborted');
  throw new AIError('网络请求失败：'+(error?.message||'无法连接百炼'),0,'network');
 }finally{
  clearTimeout(timer);
  signal?.removeEventListener?.('abort',forward);
 }
}

export async function testConnection(options){
 const result=await streamChat({...options,messages:[{role:'user',content:'只回复：连接成功'}],maxTokens:16,timeoutMs:30000});
 return result.text.trim();
}
