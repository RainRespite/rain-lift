import {dailyExercises,dayKey,libraryExercises,planFixedExercises,planOptionalExercises} from './data.js?v=2.4.1';
import {SCIENCE_REFS} from './ai-context.js?v=2.4.1';
import {applyDayScience} from './training-science.js?v=2.4.1';

export const AI_DAY_KEY='rainlift.ai.day.v1';

const cleanText=(value,max)=>typeof value==='string'?value.replace(/[\r\n\t]+/g,' ').trim().slice(0,max):'';
const validSets=value=>Number.isInteger(value)&&value>=1&&value<=99;
const validReps=value=>Array.isArray(value)&&value.length===3&&new Set(value).size===3&&value.every(reps=>Number.isInteger(reps)&&reps>=1&&reps<=999);
const validWeight=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=10000;
const baseRow=(e,suggestion)=>({id:e.id,name:e.name,unit:e.unit,fixed:!e.optional,sets:suggestion?.sets??e.target,reps:[...e.reps],weight:suggestion?.weight??e.weight,why:e.optional?'':cleanText(suggestion?.basis,40)||'按计划保留',include:true});
function balancedWeight(value,suggestion){
 if(!suggestion||suggestion.baseWeight==null)return value;
 const step=Number.isFinite(suggestion.step)?suggestion.step:null;
 const low=step?Math.max(0,suggestion.weight-step):Math.max(0,suggestion.weight*0.85);
 const high=step?Math.min(10000,suggestion.weight+step):Math.min(10000,suggestion.weight*1.15);
 return value<low||value>high?suggestion.weight:value;
}

const SET_TYPES=['working','warmup','drop','failure'];
const TRENDS=['progressing','stable','plateau','declining','insufficient'];
function validSetPlan(value,exercise,lastWorking){
 if(!Array.isArray(value)||!value.length||value.length>8)return null;
 const step=Number.isFinite(exercise.step)&&exercise.step>=.01?exercise.step:null,out=[];
 for(const [index,set] of value.entries()){
  if(!set||typeof set!=='object')return null;
  const type=SET_TYPES.includes(set.type)?set.type:'working';
  let weight=validWeight(set.weight)?set.weight:null;
  if(weight===null)return null;
  if((type==='working'||type==='failure')&&lastWorking!=null){
   const low=step?Math.max(0,lastWorking-2*step):lastWorking*0.9,
    high=step?Math.min(10000,lastWorking+2*step):lastWorking*1.1;
   if(weight<low||weight>high)weight=lastWorking;
  }
  if(!(Number.isInteger(set.reps)&&set.reps>=1&&set.reps<=999))return null;
  let rest=null;
  if(set.rest!=null){
   if(!(Number.isInteger(set.rest)&&set.rest>=15&&set.rest<=3600))return null;
   rest=set.rest;
  }
  out.push({index:index+1,type,weight,reps:set.reps,rest,...(typeof set.note==='string'&&set.note.trim()?{note:cleanText(set.note,30)}:{})});
 }
 return out;
}
function defaultSetPlan(exercise){
 const count=Math.min(8,Math.max(1,Number.isInteger(exercise.target)?exercise.target:3));
 return Array.from({length:count},(_,index)=>({index:index+1,type:'working',weight:exercise.weight,reps:exercise.reps[1]??exercise.reps[0],rest:exercise.rest}));
}
const EVIDENCE_TAGS=['文献','经验','数据'];
function validateEvidence(value){
 if(!Array.isArray(value))return [];
 const out=[];
 for(const item of value.slice(0,3)){
  if(!item||typeof item!=='object')continue;
  let tag=EVIDENCE_TAGS.includes(item.tag)?item.tag:'经验';
  const ref=typeof item.ref==='string'&&Object.hasOwn(SCIENCE_REFS,item.ref)?item.ref:null;
  if(tag==='文献'&&!ref)tag='经验';
  const claim=cleanText(item.claim,40);
  if(claim)out.push({ref:tag==='文献'?ref:null,tag,claim});
 }
 return out;
}
function validDaySetPlan(value,exercise,detailRow){
 if(!Array.isArray(value)||!value.length||value.length>8)return null;
 const recent=detailRow?.recent??[],
  step=Number.isFinite(exercise.step)&&exercise.step>=.01?exercise.step:null,
  externalRows=recent.filter(row=>row.loadMode==='external'||(detailRow?.loadMode==='external'&&(row.loadMode==='legacy'||row.loadMode==null))),
  isExternal=detailRow?.loadMode==='external'||(!['bodyweight','bodyweight_plus_extra'].includes(detailRow?.loadMode)&&externalRows.length>0),
  loadRows=isExternal?externalRows:recent,
  current=loadRows.find(row=>(row.sets??[]).some(set=>set.type==='working'||set.type==='failure')),
  work=(current?.sets??[]).filter(set=>set.type==='working'||set.type==='failure'),
  ref=work.length?Math.max(...work.map(set=>set.weight)):null,
  historicalWork=externalRows.flatMap(row=>(row.sets??[]).filter(set=>(set.type==='working'||set.type==='failure')&&validWeight(set.weight)&&Number.isInteger(set.reps)&&set.reps<=12)),
  bestE1rm=isExternal&&historicalWork.length?Math.max(...historicalWork.map(set=>set.weight*(1+set.reps/30))):null,
  highEffortSets=isExternal?externalRows.slice(0,3).flatMap((row,index)=>(row.sets??[]).filter(set=>(set.type==='working'||set.type==='failure')&&validWeight(set.weight)&&Number.isInteger(set.reps)&&Number.isFinite(set.rpe)&&set.rpe>=9.5&&!externalRows.slice(0,index).some(newer=>(newer.sets??[]).some(later=>(later.type==='working'||later.type==='failure')&&later.weight>=set.weight&&later.reps>=set.reps)))):[],
  guardNotes=[],out=[],e1rmAdjusted=[],highEffortAdjusted=[];
 const floorToStep=weight=>step===null?weight:Math.max(0,Math.floor((weight+1e-9)/step)*step);
 for(const [index,set] of value.entries()){
  if(!set||typeof set!=='object')return null;
  const type=SET_TYPES.includes(set.type)?set.type:'working';
  let weight=validWeight(set.weight)?set.weight:null;
  if(weight===null)return null;
  if(type==='working'||type==='failure'){
   const low=ref==null?(step?Math.max(0,exercise.weight-step):exercise.weight*0.9):ref*0.6,
    high=ref==null?(step?exercise.weight+step:exercise.weight*1.1):(step?ref+2*step:ref*1.1);
   if(weight<low||weight>high){
    weight=weight<low?low:high;
    guardNotes.push(`第${index+1}组已按安全范围调整`);
   }
  }
  if(!(Number.isInteger(set.reps)&&set.reps>=1&&set.reps<=999))return null;
  if((type==='working'||type==='failure')&&isExternal&&set.reps<=12&&bestE1rm!==null){
   const maxWeight=floorToStep(bestE1rm/(1+set.reps/30));
   if(weight>maxWeight){weight=maxWeight;e1rmAdjusted.push(index+1);}
  }
  if(type==='working'&&isExternal&&step!==null){
   const highEffort=highEffortSets.find(item=>weight>=item.weight&&set.reps>=item.reps);
   if(highEffort){
    const lower=floorToStep(Math.max(0,highEffort.weight-step));
    if(weight>lower){weight=lower;highEffortAdjusted.push(index+1);}
   }
  }
  let rest=null;
  if(set.rest!=null){
   if(!(Number.isInteger(set.rest)&&set.rest>=15&&set.rest<=3600))return null;
   rest=set.rest;
  }
  const note=cleanText(set.note,30);
  out.push({index:index+1,type,weight,reps:set.reps,rest,...(note?{note}:{})});
 }
 if(e1rmAdjusted.length)guardNotes.push(`第${e1rmAdjusted.join('、')}组已按近5次最高 e1RM 估值限重`);
 if(highEffortAdjusted.length)guardNotes.push(`第${highEffortAdjusted.join('、')}组已避开近3次 RPE≥9.5 高强度重量`);
 return {setPlan:out,guardNotes,hasHistory:ref!=null};
}
function setWorkCount(row){return (row.setPlan??[]).filter(set=>set.type==='working'||set.type==='failure').length;}
function rebalanceGroupSetPlans(rows,selected){
 const groups=new Map((selected??[]).filter(exercise=>typeof exercise?.group==='string'&&exercise.group.trim()).map(exercise=>[exercise.id,exercise.group.trim()]));
 const byGroup=new Map();
 for(const row of rows){const group=groups.get(row.id);if(!group)continue;if(!byGroup.has(group))byGroup.set(group,[]);byGroup.get(group).push(row);}
 for(const [group,members] of byGroup){
  if(members.length<2)continue;
  let moves=0;
  while(moves<64){
   const ranked=members.map((row,index)=>({row,index,count:setWorkCount(row)})).filter(item=>item.count>0).sort((a,b)=>a.count-b.count||a.index-b.index);
   if(ranked.length<2)break;
   const recipient=ranked[0],donor=ranked.at(-1);
   if(donor.count-recipient.count<=2||recipient.count>=8||donor.count<=1)break;
   const donorIndex=donor.row.setPlan.reduce((last,set,index)=>set.type==='working'?index:last,-1);
   const recipientSet=[...recipient.row.setPlan].reverse().find(set=>set.type==='working');
   if(donorIndex<0||!recipientSet)break;
   donor.row.setPlan.splice(donorIndex,1);
   recipient.row.setPlan.push({...recipientSet,type:'working',index:recipient.row.setPlan.length+1});
   for(const row of [recipient.row,donor.row]){
    row.setPlan.forEach((set,index)=>{set.index=index+1;});
    const working=row.setPlan.filter(set=>set.type==='working'||set.type==='failure');
    row.sets=working.length||row.setPlan.length;
    row.rest=working.at(-1)?.rest??row.rest;
    row.guardNotes??=[];
   }
   recipient.row.guardNotes.push(`组数已在${group}动作间均衡：${recipient.count}→${recipient.count+1}`);
   donor.row.guardNotes.push(`组数已在${group}动作间均衡：${donor.count}→${donor.count-1}`);
   moves++;
  }
 }
}
function hasFalseLatestSetClaim(why,detailRow){
 if(!/(最近|上次|上一次)/.test(why))return false;
 const recent=detailRow?.recent??[],latest=recent[0],work=(latest?.sets??[]).filter(set=>set.type==='working'||set.type==='failure');
 if(!latest||!work.length)return false;
 const pairs=[...why.matchAll(/(\d+(?:\.\d+)?)\s*(?:kg|公斤)\s*[×x]\s*(\d+)(?:次)?/gi)];
 const weights=[...why.matchAll(/(\d+(?:\.\d+)?)\s*(?:kg|公斤)/gi)];
 return pairs.some(match=>!work.some(set=>set.weight===Number(match[1])&&set.reps===Number(match[2])))||weights.some(match=>!work.some(set=>set.weight===Number(match[1])));
}
function factualLatestWhy(detailRow,guardNotes,unit){
 const latest=detailRow?.recent?.[0],work=(latest?.sets??[]).filter(set=>set.type==='working'||set.type==='failure');
 if(!latest||!work.length)return '历史记录不足，按本地重量校验处理 [数据]';
 const actual=work.map(set=>`${set.weight}${unit}×${set.reps}`).join('、');
 return `最近一次（${latest.date}）：${actual}；${guardNotes.length?'推荐已按逐组记录校验':'建议按这次实际表现核对'} [数据]`.slice(0,120);
}

function extractJsonObject(text){
 let raw=String(text??'').trim();
 const fence=raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
 if(fence)raw=fence[1].trim();
 const start=raw.indexOf('{');
 if(start<0)throw Error('AI 没有返回可识别的 JSON。');
 let depth=0,inString=false,escaped=false;
 for(let index=start;index<raw.length;index++){
  const char=raw[index];
  if(inString){
   if(escaped)escaped=false;
   else if(char==='\\')escaped=true;
   else if(char==='"')inString=false;
   continue;
  }
  if(char==='"'){inString=true;continue;}
  if(char==='{')depth++;
  else if(char==='}'){
   depth--;
   if(depth===0)return raw.slice(start,index+1);
  }
 }
 throw Error('AI 输出不完整，请重试；如重复出现，请缩短理由或减少动作数量。');
}

export function parseDayRecommendation(text,plan,{now=Date.now(),evidence={},science=null,today=[],detail=null,selected=null}={}){
 if(!plan)throw Error('找不到这个计划。');
 const fixed=planFixedExercises(plan),optional=planOptionalExercises(plan),
  fixedIDs=new Set(fixed.map(e=>e.id)),optionalIDs=new Set(optional.map(e=>e.id)),
  todayList=[],seenToday=new Set();
 for(const e of today??[])if(e&&typeof e.id==='string'&&!fixedIDs.has(e.id)&&!seenToday.has(e.id)){seenToday.add(e.id);todayList.push(e);}
 if(!fixed.length&&!optional.length&&!todayList.length)throw Error('这个计划还没有动作。');
 let data;try{data=JSON.parse(extractJsonObject(text));}catch(error){if(String(error.message).startsWith('AI '))throw error;throw Error('AI 返回的 JSON 无法解析，请重试。');}
 const todayIDs=new Set(todayList.map(e=>e.id)),extras=todayList.filter(e=>!optionalIDs.has(e.id)),
  byID=new Map();
 for(const e of [...fixed,...optional,...extras,...(Array.isArray(selected)?selected:[])])if(e&&typeof e.id==='string'&&!byID.has(e.id))byID.set(e.id,e);
 const hints=science?.evidence??evidence??{};
 const seen=new Set(),given=new Map();let ignored=0;
 for(const item of Array.isArray(data.exercises)?data.exercises:[]){
  const id=typeof item?.id==='string'?item.id:'';
  if(!byID.has(id)||seen.has(id)){ignored++;continue;}
  seen.add(id);given.set(id,item);
 }
 let rows;
 if(Array.isArray(selected)&&selected.length){
  rows=selected.map(e=>{
   const item=given.get(e.id),isFixed=fixedIDs.has(e.id),
    recent=detail?.[e.id]?.recent??[],
    hasHistory=recent.some(row=>(row.sets??[]).some(set=>set.type==='working'||set.type==='failure')),
    guard=Array.isArray(item?.sets)?validDaySetPlan(item.sets,e,detail?.[e.id]):null;
   let setPlan=guard?.setPlan??null,guardNotes=guard?.guardNotes??[],
    trend=TRENDS.includes(item?.trend)?item.trend:'stable',
    why=cleanText(item?.why,120);
   const next=cleanText(item?.next,60);let evidence=validateEvidence(item?.evidence);
   if(!setPlan){setPlan=defaultSetPlan(e);trend='insufficient';why=why||'AI 未返回该动作，沿用默认 [数据]';guardNotes=[];}
   if(!hasHistory&&setPlan.length&&!why.startsWith('AI 未返回')){
    trend='insufficient';
    why=`历史不足 [数据]${why?`；${why}`:''}`.slice(0,120);
   }
   const falseLatestClaim=hasFalseLatestSetClaim(why,detail?.[e.id]);
   if(falseLatestClaim)why=factualLatestWhy(detail?.[e.id],guardNotes,e.unit);
   if(falseLatestClaim||guardNotes.some(note=>/e1RM|RPE≥9\.5/.test(note)))evidence=[{ref:null,tag:'数据',claim:'负重已按本地逐组记录校验'}];
   const working=setPlan.filter(set=>set.type==='working'||set.type==='failure');
   return {
    id:e.id,name:e.name,unit:e.unit,fixed:isFixed,
    source:isFixed?'fixed':optionalIDs.has(e.id)?'plan':'library',
    sets:working.length||setPlan.length,reps:[...e.reps],weight:working[0]?.weight??e.weight,
    rest:working.at(-1)?.rest??setPlan.find(set=>set.rest!=null)?.rest??e.rest,
    setPlan,trend,why,next,evidence,guardNotes,include:true
   };
  });
  rebalanceGroupSetPlans(rows,selected);
 }else{
  rows=[...fixed.map(e=>[e,true]),...optional.map(e=>[e,false]),...extras.map(e=>[e,false])].map(([e,isFixed])=>{
   const item=given.get(e.id),suggestion=hints?.[e.id]?.suggest,isToday=todayIDs.has(e.id);
   if(!item&&!isFixed&&!isToday)return null;
   const askedSets=validSets(item?.sets)?item.sets:null,askedWeight=validWeight(item?.weight)?item.weight:null;
   let sets=askedSets??suggestion?.sets??e.target,setsAdjusted=false;
   if(suggestion&&askedSets!=null&&(askedSets<suggestion.sets-1||askedSets>suggestion.sets+1)){sets=suggestion.sets;setsAdjusted=true;}
   if(sets>12){sets=suggestion?.sets??Math.min(e.target,12);setsAdjusted=true;}
   const weight=balancedWeight(askedWeight??suggestion?.weight??e.weight,suggestion),weightAdjusted=askedWeight!=null&&weight!==askedWeight;
   return {
    id:e.id,name:e.name,unit:e.unit,fixed:isFixed,
    source:isFixed?'fixed':optionalIDs.has(e.id)?'plan':'library',
    sets,
    reps:validReps(item?.reps)?[...item.reps]:[...e.reps],
    weight,
    why:(setsAdjusted||weightAdjusted?cleanText(suggestion?.basis,40):'')||cleanText(item?.why,40)||(isFixed?(cleanText(suggestion?.basis,40)||'按计划保留'):(isToday?'今日已选':'')),include:true
   };
  }).filter(Boolean);
 }
 if(!rows.length)throw Error('AI 没有给出可用的动作，请重试。');
 const draft={format:'rainlift-ai-day',version:1,planID:plan.id,date:dayKey(now),createdAt:now,
  summary:cleanText(data.summary,60)||'今日训练推荐',planWhy:cleanText(data.planWhy,120),exercises:rows,ignored};
 if(science)applyDayScience(draft,science,plan,{now});
 return draft;
}

export function parseLibraryRecommendation(text,plan,{group='',candidates=[],evidence={},science=null,count=4,now=Date.now()}={}){
 if(!plan)throw Error('找不到这个计划。');
 const pool=(candidates??[]).filter(exercise=>exercise&&typeof exercise.id==='string');
 if(!pool.length)throw Error('这个主类还没有动作，请先到动作库添加。');
 const byID=new Map(pool.map(exercise=>[exercise.id,exercise])),
  fixed=planFixedExercises(plan),optional=planOptionalExercises(plan),
  fixedIDs=new Set(fixed.map(exercise=>exercise.id)),optionalIDs=new Set(optional.map(exercise=>exercise.id));
 let data;try{data=JSON.parse(extractJsonObject(text));}catch(error){if(String(error.message).startsWith('AI '))throw error;throw Error('AI 返回的 JSON 无法解析，请重试。');}
 const hints=science?.evidence??evidence??{},
  want=Number.isInteger(count)&&count>=1&&count<=6?count:4;
 const seen=new Set(),rows=[];let ignored=0;
 for(const item of Array.isArray(data.exercises)?data.exercises:[]){
  if(rows.length>=want)break;
  const id=typeof item?.id==='string'?item.id:'';
  if(!byID.has(id)||seen.has(id)){ignored++;continue;}
  seen.add(id);
  const candidate=byID.get(id),suggestion=hints?.[id]?.suggest,
   hasHistory=!!suggestion&&suggestion.baseWeight!=null,
   askedSets=validSets(item?.sets)?Math.min(6,item.sets):null,
   askedWeight=validWeight(item?.weight)?item.weight:null;
  let sets=askedSets??Math.min(6,suggestion?.sets??candidate.target),
   weight=hasHistory?balancedWeight(askedWeight??suggestion.weight,suggestion):candidate.weight;
  if(science?.readiness?.status==='low'&&hasHistory&&weight>suggestion.baseWeight)weight=suggestion.baseWeight;
  const weightAdjusted=askedWeight!=null&&weight!==askedWeight,
   why=!hasHistory?'无历史，沿用动作库重量':(weightAdjusted?cleanText(suggestion?.basis,40):null)||cleanText(item?.why,40)||cleanText(suggestion?.basis,40)||'从动作库选择',
   isFixed=fixedIDs.has(id);
  rows.push({
   id,name:candidate.name,unit:candidate.unit,fixed:isFixed,
   source:isFixed?'fixed':optionalIDs.has(id)?'plan':'library',
   sets,reps:validReps(item?.reps)?[...item.reps]:[...candidate.reps],weight,why,include:true
  });
 }
 if(!rows.length)throw Error('AI 没有给出可用的动作，请重试。');
 const chosen=new Set(rows.map(row=>row.id)),
  skipFixed=fixed.map(exercise=>exercise.id).filter(id=>!chosen.has(id)),
  skippedNames=fixed.filter(exercise=>skipFixed.includes(exercise.id)).map(exercise=>exercise.name);
 return {
  format:'rainlift-ai-day',version:1,mode:'library',planID:plan.id,date:dayKey(now),createdAt:now,
  summary:cleanText(data.summary,60)||`动作库推荐 · ${group||'今天'}`,group,count:want,exercises:rows,skipFixed,ignored,
  notes:skippedNames.length?[`今天跳过固定动作：${skippedNames.join('、')}；固定计划不变`]:[]
 };
}

export function reconcileDayDraft(draft,plan,{now=Date.now(),training=null}={}){
 if(!draft||draft.planID!==plan?.id||draft.date!==dayKey(now))return null;
 const fixed=planFixedExercises(plan),optional=planOptionalExercises(plan),
  fixedIDs=new Set(fixed.map(e=>e.id)),optionalIDs=new Set(optional.map(e=>e.id));
 if(draft.mode==='library'){
  const byID=new Map();
  for(const e of [...fixed,...optional,...(training?libraryExercises(training):[])])if(!byID.has(e.id))byID.set(e.id,e);
  const seen=new Set(),rows=[];
  for(const row of Array.isArray(draft.exercises)?draft.exercises:[]){
   const e=byID.get(row?.id);
   if(!e||seen.has(row.id))continue;
   seen.add(row.id);
   const isFixed=fixedIDs.has(row.id);
   rows.push({...row,name:e.name,unit:e.unit,fixed:isFixed,
    source:isFixed?'fixed':optionalIDs.has(row.id)?'plan':'library',
    include:isFixed?true:row.include!==false,
    sets:validSets(row.sets)?Math.min(6,row.sets):Math.min(6,e.target),
    reps:validReps(row.reps)?[...row.reps]:[...e.reps],
    weight:validWeight(row.weight)?row.weight:e.weight,why:cleanText(row.why,40)});
  }
  if(!rows.length)return null;
  const chosen=new Set(rows.map(row=>row.id)),
   skipFixed=(Array.isArray(draft.skipFixed)?draft.skipFixed:[]).filter(id=>fixedIDs.has(id)&&!chosen.has(id));
  return {...draft,exercises:rows,summary:cleanText(draft.summary,60)||'动作库推荐',notes:Array.isArray(draft.notes)?draft.notes.slice(0,4):[],skipFixed};
 }
 const byID=new Map([...fixed.map(e=>[e.id,{e,fixed:true}]),...optional.map(e=>[e.id,{e,fixed:false}])]);
 if(training)for(const e of libraryExercises(training))if(!byID.has(e.id))byID.set(e.id,{e,fixed:false});
 const seen=new Set(),rows=[];
 for(const row of Array.isArray(draft.exercises)?draft.exercises:[]){
  const meta=byID.get(row?.id);
  if(!meta||seen.has(row.id))continue;
  seen.add(row.id);
  rows.push({...row,name:meta.e.name,unit:meta.e.unit,fixed:meta.fixed,
   source:meta.fixed?'fixed':optionalIDs.has(row.id)?'plan':'library',
   include:meta.fixed?true:row.include!==false,
   sets:validSets(row.sets)?row.sets:meta.e.target,reps:validReps(row.reps)?[...row.reps]:[...meta.e.reps],
   weight:validWeight(row.weight)?row.weight:meta.e.weight,why:cleanText(row.why,40)});
 }
 for(const e of fixed)if(!seen.has(e.id))rows.push(baseRow(e));
 const order=new Map([...fixed,...optional].map((e,index)=>[e.id,index]));
 rows.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));
 if(training)for(const e of dailyExercises(training,plan,now)){
  if(seen.has(e.id))continue;
  seen.add(e.id);
  rows.push({id:e.id,name:e.name,unit:e.unit,fixed:false,source:optionalIDs.has(e.id)?'plan':'library',
   sets:e.target,reps:[...e.reps],weight:e.weight,why:'今日已选',include:true});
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

export function dayApplyPayload(draft){
 const included=draft.exercises.filter(e=>e.fixed||e.include!==false),overrides={},
  chosen=new Set(included.map(e=>e.id)),
  skipFixed=draft.mode==='library'?[...new Set(draft.skipFixed??[])].filter(id=>!chosen.has(id)):[];
 for(const e of included)overrides[e.id]={target:e.sets,reps:[...e.reps],weight:e.weight,...(e.rest!==undefined?{rest:e.rest}:{}),...(Array.isArray(e.setPlan)&&e.setPlan.length?{setPlan:e.setPlan.map(set=>({...set}))}:{})};
 return {ids:included.filter(e=>!e.fixed).map(e=>e.id),overrides,...(skipFixed.length?{skipFixed}:{})};
}

export function toggleDayExercise(draft,id){
 const row=draft.exercises.find(e=>e.id===id);
 if(!row)throw Error('找不到这个推荐动作。');
 if(row.fixed)throw Error('固定动作会保留，不能取消。');
 row.include=row.include===false;
 return draft;
}

export function updateDayExercise(draft,id,{sets,reps,weight,setPlan}){
 const row=draft.exercises.find(e=>e.id===id);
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
