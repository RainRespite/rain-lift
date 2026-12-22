import {dayKey,planFixedExercises,planOptionalExercises} from './data.js?v=2.5.0';
import {isExcluded} from './ai-baseline.js?v=2.5.0';

const DAY=86400000;
const COMPOUND_GROUPS=new Set(['胸','背','腿','肩']);
const KNOWN_LOAD_MODES=new Set(['external','assisted','bodyweight_plus_extra','bodyweight']);
const EVIDENCE={
 add:{ref:'ACSM2009',tag:'文献',claim:'能比目标次数多做 1–2 次时，负荷提高 2–10%'},
 failure:{ref:'REF2023',tag:'文献',claim:'没有证据表明练到力竭比不到力竭对肌肥大更有利'},
 volume:{ref:'ACSM2026',tag:'文献',claim:'肌肥大与每周≥10 组相关；力竭无额外一致收益'}
};

const setKind=set=>set?.performance?.setType??'normal';
const isWarmup=set=>setKind(set)==='warmup';
const isNormal=set=>setKind(set)==='normal';
const isFailure=set=>set?.performance?.toFailure===true;
const rpeOf=set=>{const value=set?.performance?.effort?.rpe;return Number.isFinite(value)?value:null;};
const reserveOf=set=>{const rpe=rpeOf(set);return rpe==null?0:10-rpe;};
const round1=value=>Math.round(value*10)/10;
const roundWeight=value=>Math.round(value*100)/100;
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));
const median=list=>{
 const sorted=[...list].sort((a,b)=>a-b);
 if(!sorted.length)return null;
 const mid=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
};
const dayNumber=date=>Math.round(Date.parse(date+'T00:00:00Z')/DAY);
const diffDays=(later,earlier)=>dayNumber(later)-dayNumber(earlier);
const keyOf=(id,unit)=>`${id}|${unit??''}`;
const weightText=(weight,unit)=>`${roundWeight(weight)}${unit}`;
const setText=set=>`${weightText(set.weight,'')}×${set.reps}${rpeOf(set)!=null?`@${rpeOf(set)}`:''}${isFailure(set)?'力竭':''}`;

export function createPlanContext(training,{now=Date.now(),baseline=null}={}){
 const sessions=[];
 for(const session of training?.history??[]){
  if(!session||session.ended==null||!Number.isFinite(session.ended)||session.ended>now)continue;
  if(!Number.isFinite(session.started))continue;
  sessions.push({session,date:dayKey(session.started),started:session.started});
 }
 sessions.sort((a,b)=>a.started-b.started);
 const defs=new Map();
 const put=exercise=>{
  if(!exercise?.id)return;
  const key=keyOf(exercise.id,exercise.unit);
  const current=defs.get(key)??{};
  for(const field of ['name','unit','group','step','rest','reps','weight','target'])if(exercise[field]!==undefined&&current[field]===undefined)current[field]=exercise[field];
  current.id=exercise.id;
  defs.set(key,current);
 };
 for(const plan of training?.plans??[])for(const exercise of plan.exercises??[])put(exercise);
 for(const exercise of training?.library??[])put(exercise);
 for(const {session} of sessions)for(const movement of session.movements??[])put(movement.exercise);
 const loadModes=new Map();
 for(const {session} of sessions){
  for(const movement of session.movements??[]){
   const exercise=movement.exercise;
   if(!exercise?.id)continue;
   const key=keyOf(exercise.id,exercise.unit);
   for(const set of movement.sets??[])if(set?.load?.mode&&KNOWN_LOAD_MODES.has(set.load.mode))loadModes.set(key,set.load.mode);
  }
 }
 return {now,today:dayKey(now),baseline,sessions,defs,loadModes};
}

export function resolveDefinition(context,exercise){
 const key=keyOf(exercise.id,exercise.unit);
 const base=context.defs.get(key)??{};
 const groupSource=(typeof base.group==='string'&&base.group.trim())?base.group:exercise.group;
 const reps=Array.isArray(base.reps)&&base.reps.length?base.reps:(Array.isArray(exercise.reps)&&exercise.reps.length?exercise.reps:[8,10,12]);
 const step=Number.isFinite(base.step)&&base.step>=.01?base.step:(Number.isFinite(exercise.step)&&exercise.step>=.01?exercise.step:2.5);
 const rest=Number.isFinite(base.rest)?base.rest:(Number.isFinite(exercise.rest)?exercise.rest:null);
 const weight=Number.isFinite(base.weight)?base.weight:(Number.isFinite(exercise.weight)?exercise.weight:0);
 const target=Number.isInteger(base.target)?base.target:(Number.isInteger(exercise.target)?exercise.target:3);
 return {
  id:exercise.id,unit:exercise.unit??base.unit??'kg',
  name:exercise.name??base.name??exercise.id,
  group:typeof groupSource==='string'&&groupSource.trim()?groupSource.trim():null,
  step,rest,reps:[...reps],weight,target
 };
}

function groupOfMovement(context,movement){
 const direct=movement?.exercise?.group;
 if(typeof direct==='string'&&direct.trim())return direct.trim();
 const base=context.defs.get(keyOf(movement?.exercise?.id,movement?.exercise?.unit));
 return typeof base?.group==='string'&&base.group.trim()?base.group.trim():null;
}

function recordsFor(context,definition,mode){
 const out=[];
 for(const item of context.sessions){
  const movement=(item.session.movements??[]).find(entry=>entry.exercise?.id===definition.id&&(entry.exercise?.unit??'')===definition.unit);
  if(!movement)continue;
  const sets=mode==='training'
   ?(movement.sets??[]).filter(set=>!isWarmup(set)&&Number.isFinite(set.reps)&&set.reps>=1)
   :(movement.sets??[]).filter(isNormal);
  if(!sets.length)continue;
  if(mode==='capability'){
   if(isExcluded(context.baseline,definition.id,item.session.id))continue;
   if(diffDays(context.today,item.date)>180)continue;
  }
  out.push({session:item.session,date:item.date,sets,group:groupOfMovement(context,movement)});
 }
 return out;
}

function lastMuscleTrainingDate(context,group){
 if(!group)return null;
 let last=null;
 for(const item of context.sessions){
  for(const movement of item.session.movements??[]){
   if(groupOfMovement(context,movement)!==group)continue;
   if((movement.sets??[]).some(set=>!isWarmup(set)&&Number.isFinite(set.reps)&&set.reps>=1))last=item.date;
  }
 }
 return last;
}

function muscleWeeklyAverage(context,group,cutoffDate){
 if(!group)return null;
 let count=0;
 for(const item of context.sessions){
  const age=diffDays(cutoffDate,item.date);
  if(age<=0||age>28)continue;
  for(const movement of item.session.movements??[]){
   if(groupOfMovement(context,movement)!==group)continue;
   for(const set of movement.sets??[])if(!isWarmup(set)&&Number.isFinite(set.reps)&&set.reps>=1)count++;
  }
 }
 return count/4;
}

function seriesValue(record,context,key){
 const mode=context.loadModes.get(key)??'external';
 const values=[];
 for(const set of record.sets){
  if(!isNormal(set))continue;
  if((set.load?.mode??mode)!=='external')continue;
  if(!(Number.isFinite(set.weight)&&set.weight>0))continue;
  if(!(Number.isInteger(set.reps)&&set.reps>=1&&set.reps<=12))continue;
  values.push(set.weight*(1+(set.reps+reserveOf(set))/30));
 }
 return values.length?Math.max(...values):null;
}

function lastTrainedTimestamp(context,definition){
 let last=-Infinity;
 for(const item of context.sessions){
  const movement=(item.session.movements??[]).find(entry=>entry.exercise?.id===definition.id&&(entry.exercise?.unit??'')===definition.unit);
  if(!movement)continue;
  if((movement.sets??[]).some(set=>!isWarmup(set)&&Number.isFinite(set.reps)&&set.reps>=1))last=Math.max(last,item.started);
 }
 return last;
}

function excludedRecords(context,definitions){
 const out=[],seen=new Set();
 for(const definition of definitions){
  for(const item of context.sessions){
   if(diffDays(context.today,item.date)>180)continue;
   if(!isExcluded(context.baseline,definition.id,item.session.id))continue;
   const dedupe=`${definition.id}|${item.session.id}`;
   if(seen.has(dedupe))continue;
   const movement=(item.session.movements??[]).find(entry=>entry.exercise?.id===definition.id&&(entry.exercise?.unit??'')===definition.unit);
   if(!movement)continue;
   const sets=(movement.sets??[]).filter(isNormal);
   if(!sets.length)continue;
   seen.add(dedupe);
   out.push({
    exerciseId:definition.id,exerciseName:definition.name,sessionId:item.session.id,date:item.date,
    sets:sets.map(set=>`${weightText(set.weight,definition.unit)}×${set.reps}${rpeOf(set)!=null?`@${rpeOf(set)}`:''}${isFailure(set)?'力竭':''}`).join('、')
   });
  }
 }
 return out.sort((a,b)=>b.date.localeCompare(a.date));
}

export function prescribeExercise(training,exercise,options={}){
 const now=options.now??Date.now();
 const baseline=options.baseline??null;
 const context=options.context??createPlanContext(training,{now,baseline});
 const definition=resolveDefinition(context,exercise);
 const status=options.readinessStatus??'unknown';
 const allowGroupPlus=options.allowGroupPlus!==false;
 const repMin=Math.min(...definition.reps),repMax=Math.max(...definition.reps);
 const step=definition.step;
 const group=definition.group;
 const floor=COMPOUND_GROUPS.has(group)?120:60;
 const rest=Math.max(definition.rest==null?floor:definition.rest,floor);
 const key=keyOf(definition.id,definition.unit);
 const trainingRecords=recordsFor(context,definition,'training');
 const capabilityRecords=recordsFor(context,definition,'capability');
 const lastTraining=trainingRecords.at(-1)??null;
 const lastCapability=capabilityRecords.at(-1)??null;
 const gapExercise=lastTraining?diffDays(context.today,lastTraining.date):(lastCapability?diffDays(context.today,lastCapability.date):null);
 const lastMuscle=lastMuscleTrainingDate(context,group);
 const gapMuscle=lastMuscle?diffDays(context.today,lastMuscle):null;
 const weeklyAvg=group?muscleWeeklyAverage(context,group,context.today):null;
 const regression=gapExercise!=null&&gapExercise>=14;
 const targetReserve=1+(regression?1:0)+(status==='low'?1:0);
 const metaBase={name:definition.name,group,rest,repMin,repMax,step,restSetting:definition.rest,readinessStatus:status,gapExercise,gapMuscle,weeklyAvg:weeklyAvg==null?null:round1(weeklyAvg),regression,targetReserve};

 if(!lastCapability){
  const weight=definition.weight;
  const targetReps=definition.reps[1]??definition.reps[0]??repMin;
  let setsCount=clamp(definition.target,2,3);
  if(status==='low')setsCount=Math.max(2,setsCount-1);
  const setPlan=Array.from({length:setsCount},(_,index)=>({index:index+1,type:'working',weight,reps:targetReps,rest,note:`剩 ${targetReserve} 次就停`}));
  return {
   row:{
    id:definition.id,name:definition.name,unit:definition.unit,sets:setsCount,reps:[...definition.reps],weight,rest,
    setPlan,why:`历史不足，沿用${weightText(weight,definition.unit)}默认`,
    next:`先完成${setsCount}组，记录后下次进阶`,evidence:[],guardNotes:[],include:true
   },
   meta:{...metaBase,mode:'no-history',plusEligible:false,weight,weightAction:'默认重量',targetReps,setsCount,capability:null,capabilityBasis:[]}
  };
 }

 const lastSets=lastCapability.sets;
 const counts=new Map();
 for(const set of lastSets)counts.set(set.weight,(counts.get(set.weight)??0)+1);
 let mainWeight=null,bestCount=-1;
 for(const [weight,count] of [...counts.entries()].sort((a,b)=>b[0]-a[0]))if(count>bestCount){bestCount=count;mainWeight=weight;}
 const mainSets=lastSets.filter(set=>set.weight===mainWeight);
 const hasFailure=lastSets.some(isFailure);
 const loadMode=context.loadModes.get(key)??'unknown';
 const special=repMax>12||loadMode!=='external'||/递减/.test(definition.name);
 const metaCommon={
  ...metaBase,mode:special?'special':'standard',lastCapDate:lastCapability.date,lastCapSets:lastSets.map(setText).join('、'),
  mainWeight,mainSets:mainSets.map(setText).join('、'),lastCapSetsCount:lastSets.length,hasFailure
 };

 if(special){
  const structure=lastSets.slice(0,8).map(set=>({weight:set.weight,reps:set.reps}));
  const allAtUpper=structure.length>0&&structure.every(set=>set.reps>=repMax);
  const anyRpe10=lastSets.slice(0,8).some(set=>{const rpe=rpeOf(set);return rpe!=null&&rpe>=10;});
  const reducedForMuscle=gapMuscle!=null&&gapMuscle>=21;
  const addStep=allAtUpper&&!hasFailure&&!anyRpe10&&status!=='low'&&!reducedForMuscle;
  const weights=structure.map(set=>addStep?roundWeight(set.weight+step):set.weight);
  let setsCount=structure.length;
  if(reducedForMuscle)setsCount=Math.max(1,setsCount-1);
  if(status==='low')setsCount=Math.max(1,setsCount-1);
  const setPlan=structure.slice(0,setsCount).map((set,index)=>({
   index:index+1,type:'working',weight:weights[index],reps:set.reps,rest,note:`剩 ${targetReserve} 次就停`
  }));
  const leadWeight=weights[0],leadReps=structure[0].reps;
  let why;
  if(addStep)why=`上次全达上限，加到${weightText(leadWeight,definition.unit)}`;
  else if(reducedForMuscle)why=`肌群${gapMuscle}天没练，少做1组`;
  else if(status==='low')why=`恢复偏低，按${weightText(leadWeight,definition.unit)}×${leadReps}少做1组`;
  else why=`照上次结构${weightText(leadWeight,definition.unit)}×${leadReps}`;
  const next=addStep
   ?`${weightText(leadWeight,definition.unit)} 各组全 ${repMax} 次就再加一档`
   :allAtUpper
    ?`${weightText(leadWeight,definition.unit)} 各组全 ${repMax} 次就加一档`
    :`${weightText(leadWeight,definition.unit)} 做到 ${leadReps}→${repMax} 次再加一档`;
  const evidence=hasFailure||anyRpe10||status==='low'?[EVIDENCE.failure]:[];
  return {
   row:{
    id:definition.id,name:definition.name,unit:definition.unit,sets:setsCount,reps:[...definition.reps],weight:leadWeight,rest,
    setPlan,why:why.slice(0,25),next:next.slice(0,25),evidence,guardNotes:[],include:true
   },
   meta:{...metaCommon,plusEligible:false,weight:leadWeight,weightAction:addStep?'加一档（特殊动作全达上限）':reducedForMuscle?'少1组':'照上次结构',targetReps:leadReps,setsCount,capability:null,capabilityBasis:[],addStep,reducedForMuscle,allAtUpper}
  };
 }

 const capabilityValues=capabilityRecords.map(record=>({date:record.date,value:seriesValue(record,context,key),setsCount:record.sets.length})).filter(item=>item.value!=null);
 let capability=null,capabilityBasis=[];
 if(capabilityValues.length>=3){capabilityBasis=capabilityValues.slice(-3);capability=median(capabilityBasis.map(item=>item.value));}
 else if(capabilityValues.length===2){capabilityBasis=capabilityValues.slice(-2);capability=Math.min(...capabilityBasis.map(item=>item.value));}
 const maxRepsAt=weight=>capability==null||!(weight>0)?null:round1((capability/weight-1)*30);

 if(capability==null){
  const reducedForMuscle=gapMuscle!=null&&gapMuscle>=21;
  let setsCount=clamp(lastSets.length,2,4);
  if(reducedForMuscle)setsCount=Math.max(2,setsCount-1);
  if(status==='low')setsCount=Math.max(2,setsCount-1);
  const structure=lastSets.slice(0,setsCount).map((set,index)=>({
   index:index+1,type:'working',weight:set.weight,reps:set.reps,rest,note:`剩 ${targetReserve} 次就停`
  }));
  const why=`样本不足，照上次${weightText(mainWeight,definition.unit)}做`;
  const next=`${weightText(mainWeight,definition.unit)} 各组全 ${repMax} 次后就加一档`;
  return {
   row:{
    id:definition.id,name:definition.name,unit:definition.unit,sets:setsCount,reps:[...definition.reps],weight:mainWeight,rest,
    setPlan:structure,why:why.slice(0,25),next:next.slice(0,25),evidence:hasFailure?[EVIDENCE.failure]:[],guardNotes:[],include:true
   },
   meta:{...metaCommon,plusEligible:false,weight:mainWeight,weightAction:'照上次做（能力样本不足2次）',targetReps:structure[0]?.reps??repMin,setsCount,capability:null,capabilityBasis:[]}
  };
 }

 const maxAtMain=maxRepsAt(mainWeight);
 const addCheck=(()=>{
  if(status==='low')return {ok:false,why:'恢复偏低不加重'};
  if(mainSets.length<2)return {ok:false,why:'主组不足2组'};
  if(!mainSets.every(set=>set.reps>=repMax))return {ok:false,why:'主组未全部达到区间上限'};
  if(!mainSets.every(set=>!isFailure(set)&&!(rpeOf(set)!=null&&rpeOf(set)>=10)))return {ok:false,why:'主组含力竭或 RPE10'};
  const nextWeight=roundWeight(mainWeight+step);
  const nextMax=maxRepsAt(nextWeight);
  if(nextMax==null||nextMax<repMin+targetReserve)return {ok:false,why:`新重量最多${nextMax}次，低于${repMin}+${targetReserve}`};
  return {ok:true,why:`新重量最多${nextMax}次，达到${repMin}+${targetReserve}`};
 })();
 const dropByReps=mainSets.length>0&&mainSets.filter(set=>set.reps<repMin).length>mainSets.length/2;
 const dropByMuscle=gapMuscle!=null&&gapMuscle>=21;

 let weight=mainWeight,weightAction='沿用主重量';
 if(dropByReps||dropByMuscle){
  weight=roundWeight(Math.max(0,mainWeight-step));
  weightAction=dropByReps?'减一档（过半主组低于下限）':'减一档（肌群≥21天没练）';
 }else if(addCheck.ok){
  weight=roundWeight(mainWeight+step);
  weightAction='加一档（主组打满、无RPE10/力竭，能力支持）';
 }
 if(regression){
  let guard=0;
  while(weight>0&&maxRepsAt(weight)!=null&&maxRepsAt(weight)<repMin+targetReserve&&guard++<40){
   weight=roundWeight(Math.max(0,weight-step));
   weightAction='回归课继续减档（能力不足以下限+余力）';
  }
 }
 const maxAtWeight=maxRepsAt(weight);
 const targetReps=clamp(Math.floor(maxAtWeight-targetReserve),repMin,repMax);
 const setCountSource=capabilityBasis.length?capabilityBasis.map(item=>item.setsCount):capabilityRecords.slice(-3).map(record=>record.sets.length);
 let setsCount=clamp(Math.floor(median(setCountSource)),2,4);
 if(dropByMuscle)setsCount=Math.max(2,setsCount-1);
 const plusEligible=setsCount<4&&weeklyAvg!=null&&weeklyAvg<10&&!hasFailure&&!regression&&status!=='low';
 if(allowGroupPlus&&plusEligible)setsCount=Math.min(4,setsCount+1);
 if(status==='low')setsCount=Math.max(2,setsCount-1);
 const setPlan=[];
 for(let index=1;index<=setsCount;index++){
  let setWeight=weight,setReps=targetReps;
  if(setsCount===4&&index===4){setWeight=roundWeight(Math.max(0,weight-step));setReps=Math.min(repMax,targetReps+1);}
  setPlan.push({index,type:'working',weight:setWeight,reps:setReps,rest,note:`剩 ${targetReserve} 次就停`});
 }
 const rpes=mainSets.map(rpeOf).filter(Number.isFinite);
 const maxRpe=rpes.length?Math.max(...rpes):null;
 const mainFailure=mainSets.some(isFailure);
 const topMainReps=Math.max(...mainSets.map(set=>set.reps));
 let why;
 if(weightAction.startsWith('加一档'))why=`上次${weightText(mainWeight,definition.unit)}×${topMainReps}打满，升${weightText(weight,definition.unit)}`;
 else if(regression)why=`停练${gapExercise}天，回归${weightText(weight,definition.unit)}×${targetReps}`;
 else if(mainFailure)why=`上次力竭，今天${weightText(weight,definition.unit)}×${targetReps}`;
 else if(maxRpe!=null&&maxRpe>=9.5)why=`上次有RPE${maxRpe}，今天${weightText(weight,definition.unit)}×${targetReps}`;
 else if(dropByMuscle)why=`肌群${gapMuscle}天没练，今天${weightText(weight,definition.unit)}×${targetReps}`;
 else if(dropByReps)why=`上次过半低于${repMin}次，降到${weightText(weight,definition.unit)}`;
 else why=`按上次${weightText(mainWeight,definition.unit)}，今天${weightText(weight,definition.unit)}×${targetReps}`;
 const nextWeight=roundWeight(weight+step);
 const next=`${weightText(weight,definition.unit)} 各组全 ${repMax} 次就上 ${weightText(nextWeight,definition.unit)}`;
 let evidence=[];
 if(weightAction.startsWith('加一档'))evidence=[EVIDENCE.add];
 else if(mainFailure||(maxRpe!=null&&maxRpe>=9.5)||status==='low')evidence=[EVIDENCE.failure];
 else if(plusEligible&&allowGroupPlus)evidence=[EVIDENCE.volume];

 return {
  row:{
   id:definition.id,name:definition.name,unit:definition.unit,sets:setsCount,reps:[...definition.reps],weight,rest,
   setPlan,why:why.slice(0,25),next:next.slice(0,25),evidence,guardNotes:[],include:true
  },
  meta:{
   ...metaCommon,plusEligible,weight,weightAction,targetReps,setsCount,
   capability:round1(capability),capabilityBasis:capabilityBasis.map(item=>({date:item.date,value:round1(item.value)})),
   maxRepsAtWeight:maxAtWeight,maxRepsAtMain:maxAtMain,addCheck,dropByReps,dropByMuscle,topMainReps
  }
 };
}

export function buildLocalDayDraft(training,plan,options={}){
 if(!plan)throw Error('找不到这个计划。');
 const now=options.now??Date.now();
 const baseline=options.baseline??null;
 const readinessStatus=options.readinessStatus??'unknown';
 const context=createPlanContext(training,{now,baseline});
 const mode=options.mode==='library'?'library':'plan';
 const fixed=planFixedExercises(plan),optional=planOptionalExercises(plan);
 const fixedIds=new Set(fixed.map(exercise=>exercise.id)),optionalIds=new Set(optional.map(exercise=>exercise.id));
 let selected;
 if(mode==='plan'){
  selected=Array.isArray(options.selected)?options.selected.filter(exercise=>exercise?.id):[];
  if(!selected.length)throw Error('这个计划今天还没有动作。');
 }else{
  const pool=(options.candidates??[]).filter(exercise=>exercise?.id);
  if(!pool.length)throw Error('这个主类还没有动作，请先到动作库添加。');
  const ranked=pool.map((exercise,index)=>({exercise,index,last:lastTrainedTimestamp(context,resolveDefinition(context,exercise))}));
  ranked.sort((a,b)=>a.last<b.last?-1:a.last>b.last?1:a.index-b.index);
  const want=Number.isInteger(options.count)&&options.count>=1&&options.count<=6?options.count:4;
  selected=ranked.slice(0,want).map(item=>item.exercise);
 }
 const firstPass=selected.map(exercise=>prescribeExercise(training,exercise,{now,baseline,readinessStatus,allowGroupPlus:false,context}));
 const grantedGroups=new Set();
 const results=firstPass.map((result,index)=>{
  let finalResult=result;
  if(result.meta.plusEligible&&result.meta.group&&!grantedGroups.has(result.meta.group)&&readinessStatus!=='low'){
   grantedGroups.add(result.meta.group);
   finalResult=prescribeExercise(training,selected[index],{now,baseline,readinessStatus,allowGroupPlus:true,context});
  }
  return finalResult;
 });
 const chosenIds=new Set(selected.map(exercise=>exercise.id));
 const rows=results.map((result,index)=>{
  const exercise=selected[index],isFixed=fixedIds.has(exercise.id);
  const source=isFixed?'fixed':optionalIds.has(exercise.id)?'plan':'library';
  return {...result.row,fixed:isFixed,source};
 });
 const totalSets=rows.reduce((sum,row)=>sum+row.sets,0);
 const groupTotals=new Map();
 results.forEach(result=>{if(result.meta.group)groupTotals.set(result.meta.group,(groupTotals.get(result.meta.group)??0)+result.row.sets);});
 const notes=[];
 if(readinessStatus==='low')notes.push('恢复信号偏低：今天不加重、组数 -1');
 let skipFixed=[];
 if(mode==='library'){
  skipFixed=fixed.map(exercise=>exercise.id).filter(id=>!chosenIds.has(id));
  const skippedNames=fixed.filter(exercise=>skipFixed.includes(exercise.id)).map(exercise=>exercise.name);
  if(skippedNames.length)notes.push(`今天跳过固定动作：${skippedNames.join('、')}；固定计划不变`);
 }
 const groupText=[...groupTotals.entries()].map(([name,sets])=>`${name} ${sets} 组`).join('，');
 const summary=mode==='library'?`动作库推荐 · ${options.group??''}`.trim():`今日 ${rows.length} 个动作 · ${totalSets} 组`;
 const planWhy=mode==='library'
  ?`本地规则按间隔优先选 ${rows.length} 个动作，共 ${totalSets} 组`
  :`${groupText?`${groupText}；`:''}按最近 3 次能力与停练情况安排`;
 const definitions=selected.map(exercise=>resolveDefinition(context,exercise));
 const exclusions=excludedRecords(context,definitions);
 return {
  format:'rainlift-ai-day',version:2,source:'local',mode,planID:plan.id,date:dayKey(now),createdAt:now,
  summary,planWhy,exercises:rows,
  ...(mode==='library'?{group:options.group??'',count:rows.length,skipFixed}:{}),
  ...(notes.length?{notes}:{}),
  exclusions
 };
}
