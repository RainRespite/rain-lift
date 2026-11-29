import {dayKey,planFixedExercises,planOptionalExercises} from './data.js?v=2.1.0';

export const AI_DAY_KEY='rainlift.ai.day.v1';

const cleanText=(value,max)=>typeof value==='string'?value.replace(/[\r\n\t]+/g,' ').trim().slice(0,max):'';
const validSets=value=>Number.isInteger(value)&&value>=1&&value<=99;
const validReps=value=>Array.isArray(value)&&value.length===3&&new Set(value).size===3&&value.every(reps=>Number.isInteger(reps)&&reps>=1&&reps<=999);
const validWeight=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=10000;
const baseRow=e=>({id:e.id,name:e.name,unit:e.unit,fixed:!e.optional,sets:e.target,reps:[...e.reps],weight:e.weight,why:e.optional?'':'按计划保留',include:true});

export function parseDayRecommendation(text,plan,{now=Date.now()}={}){
 if(!plan)throw Error('找不到这个计划。');
 const fixed=planFixedExercises(plan),optional=planOptionalExercises(plan);
 if(!fixed.length&&!optional.length)throw Error('这个计划还没有动作。');
 let raw=String(text??'').trim();
 const fence=raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
 if(fence)raw=fence[1].trim();
 const start=raw.indexOf('{'),end=raw.lastIndexOf('}');
 if(start<0||end<=start)throw Error('AI 没有返回可识别的 JSON。');
 let data;try{data=JSON.parse(raw.slice(start,end+1));}catch{throw Error('AI 返回的 JSON 无法解析，请重试。');}
 const byID=new Map([...fixed,...optional].map(e=>[e.id,e]));
 const seen=new Set(),given=new Map();let ignored=0;
 for(const item of Array.isArray(data.exercises)?data.exercises:[]){
  const id=typeof item?.id==='string'?item.id:'';
  if(!byID.has(id)||seen.has(id)){ignored++;continue;}
  seen.add(id);given.set(id,item);
 }
 const rows=[...fixed.map(e=>[e,true]),...optional.map(e=>[e,false])].map(([e,isFixed])=>{
  const item=given.get(e.id);
  if(!item&&!isFixed)return null;
  return {
   id:e.id,name:e.name,unit:e.unit,fixed:isFixed,
   sets:validSets(item?.sets)?item.sets:e.target,
   reps:validReps(item?.reps)?[...item.reps]:[...e.reps],
   weight:validWeight(item?.weight)?item.weight:e.weight,
   why:cleanText(item?.why,40)||(isFixed?'按计划保留':''),include:true
  };
 }).filter(Boolean);
 if(!rows.length)throw Error('AI 没有给出可用的动作，请重试。');
 return {format:'rainlift-ai-day',version:1,planID:plan.id,date:dayKey(now),createdAt:now,
  summary:cleanText(data.summary,60)||'今日训练推荐',exercises:rows,ignored};
}

export function reconcileDayDraft(draft,plan,{now=Date.now()}={}){
 if(!draft||draft.planID!==plan?.id||draft.date!==dayKey(now))return null;
 const fixed=planFixedExercises(plan),optional=planOptionalExercises(plan),
  byID=new Map([...fixed.map(e=>[e.id,{e,fixed:true}]),...optional.map(e=>[e.id,{e,fixed:false}])]),
  seen=new Set(),rows=[];
 for(const row of Array.isArray(draft.exercises)?draft.exercises:[]){
  const meta=byID.get(row?.id);
  if(!meta||seen.has(row.id))continue;
  seen.add(row.id);
  rows.push({...row,name:meta.e.name,unit:meta.e.unit,fixed:meta.fixed,include:meta.fixed?true:row.include!==false,
   sets:validSets(row.sets)?row.sets:meta.e.target,reps:validReps(row.reps)?[...row.reps]:[...meta.e.reps],
   weight:validWeight(row.weight)?row.weight:meta.e.weight,why:cleanText(row.why,40)});
 }
 for(const e of fixed)if(!seen.has(e.id))rows.push(baseRow(e));
 const order=new Map([...fixed,...optional].map((e,index)=>[e.id,index]));
 rows.sort((a,b)=>order.get(a.id)-order.get(b.id));
 return {...draft,exercises:rows,summary:cleanText(draft.summary,60)||'今日训练推荐'};
}

export function readDayDraft(storage,plan,{now=Date.now()}={}){
 try{return reconcileDayDraft(JSON.parse(storage.getItem(AI_DAY_KEY)??'null'),plan,{now});}catch{return null;}
}

export function writeDayDraft(storage,draft){
 storage.setItem(AI_DAY_KEY,JSON.stringify(draft));
}

export function clearDayDraft(storage){
 storage.removeItem(AI_DAY_KEY);
}

export function dayApplyPayload(draft){
 const included=draft.exercises.filter(e=>e.fixed||e.include!==false),overrides={};
 for(const e of included)overrides[e.id]={target:e.sets,reps:[...e.reps],weight:e.weight};
 return {ids:included.filter(e=>!e.fixed).map(e=>e.id),overrides};
}

export function toggleDayExercise(draft,id){
 const row=draft.exercises.find(e=>e.id===id);
 if(!row)throw Error('找不到这个推荐动作。');
 if(row.fixed)throw Error('固定动作会保留，不能取消。');
 row.include=row.include===false;
 return draft;
}

export function updateDayExercise(draft,id,{sets,reps,weight}){
 const row=draft.exercises.find(e=>e.id===id);
 if(!row)throw Error('找不到这个推荐动作。');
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
