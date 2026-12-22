import {dailyExercises,dayKey,libraryExercises,planFixedExercises,planOptionalExercises} from './data.js?v=2.5.0';

export const AI_DAY_KEY='rainlift.ai.day.v1';
export const AI_DAY_VERSION=2;

const cleanText=(value,max)=>typeof value==='string'?value.replace(/[\r\n\t]+/g,' ').trim().slice(0,max):'';
const validSets=value=>Number.isInteger(value)&&value>=1&&value<=99;
const validReps=value=>Array.isArray(value)&&value.length===3&&new Set(value).size===3&&value.every(reps=>Number.isInteger(reps)&&reps>=1&&reps<=999);
const validWeight=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=10000;
const baseRow=exercise=>({
 id:exercise.id,name:exercise.name,unit:exercise.unit,fixed:!exercise.optional,
 sets:exercise.target,reps:[...exercise.reps],weight:exercise.weight,why:'按计划保留',include:true
});

export function reconcileDayDraft(draft,plan,{now=Date.now(),training=null}={}){
 if(!draft||draft.format!=='rainlift-ai-day'||draft.version!==AI_DAY_VERSION||draft.planID!==plan?.id||draft.date!==dayKey(now))return null;
 const fixed=planFixedExercises(plan),optional=planOptionalExercises(plan),
  fixedIDs=new Set(fixed.map(exercise=>exercise.id)),optionalIDs=new Set(optional.map(exercise=>exercise.id));
 if(draft.mode==='library'){
  const byID=new Map();
  for(const exercise of [...fixed,...optional,...(training?libraryExercises(training):[])])if(!byID.has(exercise.id))byID.set(exercise.id,exercise);
  const seen=new Set(),rows=[];
  for(const row of Array.isArray(draft.exercises)?draft.exercises:[]){
   const exercise=byID.get(row?.id);
   if(!exercise||seen.has(row.id))continue;
   seen.add(row.id);
   const isFixed=fixedIDs.has(row.id);
   rows.push({...row,name:exercise.name,unit:exercise.unit,fixed:isFixed,
    source:isFixed?'fixed':optionalIDs.has(row.id)?'plan':'library',
    include:isFixed?true:row.include!==false,
    sets:validSets(row.sets)?Math.min(6,row.sets):Math.min(6,exercise.target),
    reps:validReps(row.reps)?[...row.reps]:[...exercise.reps],
    weight:validWeight(row.weight)?row.weight:exercise.weight,why:cleanText(row.why,60)});
  }
  if(!rows.length)return null;
  const chosen=new Set(rows.map(row=>row.id)),
   skipFixed=(Array.isArray(draft.skipFixed)?draft.skipFixed:[]).filter(id=>fixedIDs.has(id)&&!chosen.has(id));
  return {...draft,exercises:rows,summary:cleanText(draft.summary,60)||'动作库推荐',notes:Array.isArray(draft.notes)?draft.notes.slice(0,4):[],skipFixed};
 }
 const byID=new Map([...fixed.map(exercise=>[exercise.id,{exercise,fixed:true}]),...optional.map(exercise=>[exercise.id,{exercise,fixed:false}])]);
 if(training)for(const exercise of libraryExercises(training))if(!byID.has(exercise.id))byID.set(exercise.id,{exercise,fixed:false});
 const seen=new Set(),rows=[];
 for(const row of Array.isArray(draft.exercises)?draft.exercises:[]){
  const meta=byID.get(row?.id);
  if(!meta||seen.has(row.id))continue;
  seen.add(row.id);
  rows.push({...row,name:meta.exercise.name,unit:meta.exercise.unit,fixed:meta.fixed,
   source:meta.fixed?'fixed':optionalIDs.has(row.id)?'plan':'library',
   include:meta.fixed?true:row.include!==false,
   sets:validSets(row.sets)?row.sets:meta.exercise.target,reps:validReps(row.reps)?[...row.reps]:[...meta.exercise.reps],
   weight:validWeight(row.weight)?row.weight:meta.exercise.weight,why:cleanText(row.why,60)});
 }
 for(const exercise of fixed)if(!seen.has(exercise.id))rows.push(baseRow(exercise));
 const order=new Map([...fixed,...optional].map((exercise,index)=>[exercise.id,index]));
 rows.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));
 if(training)for(const exercise of dailyExercises(training,plan,now)){
  if(seen.has(exercise.id))continue;
  seen.add(exercise.id);
  rows.push({id:exercise.id,name:exercise.name,unit:exercise.unit,fixed:false,source:optionalIDs.has(exercise.id)?'plan':'library',
   sets:exercise.target,reps:[...exercise.reps],weight:exercise.weight,why:'今日已选',include:true});
 }
 return {...draft,exercises:rows,summary:cleanText(draft.summary,60)||'今日训练推荐',notes:Array.isArray(draft.notes)?draft.notes.slice(0,4):[]};
}

export function readDayDraft(storage,plan,{now=Date.now(),training=null}={}){
 try{return reconcileDayDraft(JSON.parse(storage.getItem(AI_DAY_KEY)??'null'),plan,{now,training});}catch{return null;}
}

export function writeDayDraft(storage,draft){
 storage.setItem(AI_DAY_KEY,JSON.stringify(draft));
}

export function clearDayDraft(storage){
 storage.removeItem(AI_DAY_KEY);
}

export function takeLegacyDayDraft(storage,plan=null,{now=Date.now()}={}){
 let raw=null;
 try{raw=JSON.parse(storage.getItem(AI_DAY_KEY)??'null');}catch{storage.removeItem(AI_DAY_KEY);return null;}
 if(!raw)return null;
 if(raw.format==='rainlift-ai-day'&&raw.version===AI_DAY_VERSION)return null;
 storage.removeItem(AI_DAY_KEY);
 if(plan&&raw.planID===plan.id&&raw.date===dayKey(now))return {mode:raw.mode==='library'?'library':'plan',group:raw.group,count:raw.count};
 return null;
}

export function dayApplyPayload(draft){
 const included=draft.exercises.filter(row=>row.fixed||row.include!==false),overrides={},
  chosen=new Set(included.map(row=>row.id)),
  skipFixed=draft.mode==='library'?[...new Set(draft.skipFixed??[])].filter(id=>!chosen.has(id)):[];
 for(const row of included)overrides[row.id]={target:row.sets,reps:[...row.reps],weight:row.weight,...(row.rest!==undefined?{rest:row.rest}:{}),...(Array.isArray(row.setPlan)&&row.setPlan.length?{setPlan:row.setPlan.map(set=>({...set}))}:{})};
 return {ids:included.filter(row=>!row.fixed).map(row=>row.id),overrides,...(skipFixed.length?{skipFixed}:{})};
}

export function toggleDayExercise(draft,id){
 const row=draft.exercises.find(exercise=>exercise.id===id);
 if(!row)throw Error('找不到这个推荐动作。');
 if(row.fixed)throw Error('固定动作会保留，不能取消。');
 row.include=row.include===false;
 return draft;
}

export function updateDayExercise(draft,id,{sets,reps,weight,setPlan}){
 const row=draft.exercises.find(exercise=>exercise.id===id);
 if(!row)throw Error('找不到这个推荐动作。');
 if(setPlan!==undefined){
  if(!Array.isArray(setPlan)||!setPlan.length||setPlan.length>8||!setPlan.every(set=>set&&validWeight(set.weight)&&Number.isInteger(set.reps)&&set.reps>=1&&set.reps<=999&&(set.rest===null||set.rest===undefined||(Number.isInteger(set.rest)&&set.rest>=15&&set.rest<=3600))))throw Error('逐组推荐格式不正确。');
  row.setPlan=setPlan.map((set,index)=>({...set,rest:set.rest===undefined?null:set.rest,index:index+1}));
  const working=row.setPlan.filter(set=>set.type==='working'||set.type==='failure');
  row.sets=working.length||row.setPlan.length;
  row.weight=working[0]?.weight??row.weight;
 }
 if(sets!==undefined){
  if(!validSets(sets))throw Error('组数需要 1–99 之间的整数。');
  row.sets=sets;
 }
 if(reps!==undefined){
  if(!validReps(reps))throw Error('次数需要三个不同的 1–999 整数。');
  row.reps=[...reps];
 }
 if(weight!==undefined){
  if(!validWeight(weight))throw Error('重量需要 0–10000 之间的数字。');
  row.weight=weight;
 }
 return draft;
}
