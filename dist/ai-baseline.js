export const AI_BASELINE_KEY='rainlift.ai.baseline.v1';
export const AI_BASELINE_FORMAT='rainlift-ai-baseline';
const BAD_KEYS=new Set(['__proto__','constructor','prototype']);
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=200&&!BAD_KEYS.has(value);

export function emptyBaseline(){
 return {format:AI_BASELINE_FORMAT,version:1,excluded:{}};
}

export function validateBaseline(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.format!==AI_BASELINE_FORMAT||value.version!==1)throw Error('AI 基线格式不受支持。');
 const excluded=value.excluded;
 if(!excluded||typeof excluded!=='object'||Array.isArray(excluded))throw Error('AI 基线格式不受支持。');
 for(const [exerciseId,sessions] of Object.entries(excluded)){
  if(!validId(exerciseId)||!sessions||typeof sessions!=='object'||Array.isArray(sessions))throw Error('AI 基线格式不受支持。');
  for(const [sessionId,flag] of Object.entries(sessions))if(!validId(sessionId)||flag!==true)throw Error('AI 基线格式不受支持。');
 }
 return value;
}

export function parseBaseline(raw){
 return validateBaseline(JSON.parse(raw));
}

export function readBaseline(storage){
 try{
  const raw=storage.getItem(AI_BASELINE_KEY);
  return raw==null?emptyBaseline():parseBaseline(raw);
 }catch{return emptyBaseline();}
}

export function writeBaseline(storage,baseline){
 validateBaseline(baseline);
 storage.setItem(AI_BASELINE_KEY,JSON.stringify(baseline));
}

export function isExcluded(baseline,exerciseId,sessionId){
 return baseline?.excluded?.[exerciseId]?.[sessionId]===true;
}

export function setBaselineExclusion(baseline,exerciseId,sessionId,excluded){
 if(!validId(exerciseId)||!validId(sessionId))throw Error('记录标识不正确。');
 const next=baseline?validateBaseline(structuredClone(baseline)):emptyBaseline();
 const sessions=next.excluded[exerciseId]??(next.excluded[exerciseId]={});
 if(excluded)sessions[sessionId]=true;
 else{
  delete sessions[sessionId];
  if(!Object.keys(sessions).length)delete next.excluded[exerciseId];
 }
 return next;
}

export function toggleBaselineExclusion(storage,exerciseId,sessionId){
 const current=readBaseline(storage);
 const next=setBaselineExclusion(current,exerciseId,sessionId,!isExcluded(current,exerciseId,sessionId));
 writeBaseline(storage,next);
 return {baseline:next,excluded:isExcluded(next,exerciseId,sessionId)};
}
