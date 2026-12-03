import {validateLoad,validateSnapshot} from './load.js?v=2.4.1';
import {EFFORT_DISPLAYS,setPerformance,validatePerformance} from './performance.js?v=2.4.1';
import {progressionTarget,validateProgression,validateProgressionTarget} from './progression.js?v=2.4.1';
export const KEY='rainlift.web.v1';
export const TRAINING_V2_KEY='rainlift.web.v2';
export const EXERCISE_GROUPS=['背','肩','胸','腿','核心','手臂'];
export const uid=()=>crypto.randomUUID();
export const dayKey=(now=Date.now())=>{const d=new Date(now);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const DATE_KEY=/^\d{4}-\d{2}-\d{2}$/;
export const exercise=(name='新动作',weight=20,reps=[8,9,10],rest=90)=>({id:uid(),name,weight,unit:'kg',step:2.5,reps,rest,target:3});
export function initial(){return {format:'rainlift-web',version:1,plans:[{id:uid(),name:'拉 · 背部与二头',exercises:[exercise('宽距高位下拉',40),exercise('坐姿划船',35),exercise('哑铃弯举',10,[10,12,15],60)]},{id:uid(),name:'推 · 胸肩与三头',exercises:[exercise('卧推',40,[8,9,10],120),exercise('哑铃肩推',12.5),exercise('侧平举',5,[12,15,20],60)]}],history:[],active:null,rest:null};}
const finite=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const integer=(x,min,max)=>Number.isInteger(x)&&finite(x,min,max);
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=200;
// Stored loosely so a hand-edited or future label can never lock the whole
// training store; the writers below always normalize before saving.
const groupText=x=>x==null||(typeof x==='string'&&x.trim().length>0&&x.length<=24);
const ids=xs=>Array.isArray(xs)&&xs.every(x=>text(x.id))&&new Set(xs.map(x=>x.id)).size===xs.length;
// A plan's daily picks live on the plan and are stamped with the local date.
// Optional overrides only change today's target/reps/weight; the plan itself stays.
const setPlanValid=s=>Array.isArray(s)&&s.length>=1&&s.length<=8&&s.every(set=>set&&typeof set==='object'&&finite(set.weight,0,10000)&&integer(set.reps,1,999)&&(set.rest===null||set.rest===undefined||integer(set.rest,15,3600))&&(set.type===undefined||['working','warmup','drop','failure'].includes(set.type)));
const overrideValue=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>['target','reps','weight','rest','setPlan'].includes(k))&&(v.target===undefined||integer(v.target,1,99))&&(v.reps===undefined||(Array.isArray(v.reps)&&v.reps.length===3&&new Set(v.reps).size===3&&v.reps.every(r=>integer(r,1,999))))&&(v.weight===undefined||finite(v.weight,0,10000))&&(v.rest===undefined||integer(v.rest,15,3600))&&(v.setPlan===undefined||setPlanValid(v.setPlan));
const dayOverridesValid=o=>o===undefined||(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(id=>text(id)&&!['__proto__','constructor','prototype'].includes(id)&&overrideValue(o[id])));
const daySkipValid=s=>s===undefined||(Array.isArray(s)&&s.every(text)&&new Set(s).size===s.length);
const dailyPicks=p=>p.daily===undefined||!!(p.daily&&typeof p.daily==='object'&&DATE_KEY.test(p.daily.date)&&Array.isArray(p.daily.ids)&&p.daily.ids.every(text)&&new Set(p.daily.ids).size===p.daily.ids.length&&dayOverridesValid(p.daily.overrides)&&daySkipValid(p.daily.skipFixed));
export function validate(d){
 const ex=e=>e&&text(e.id)&&text(e.name)&&(e.knownNames==null||(Array.isArray(e.knownNames)&&e.knownNames.every(text)&&e.knownNames.includes(e.name)))&&typeof e.unit==='string'&&e.unit.length<=30&&finite(e.weight,0,10000)&&finite(e.step,.01,1000)&&integer(e.target,1,99)&&integer(e.rest,15,3600)&&Array.isArray(e.reps)&&e.reps.length===3&&new Set(e.reps).size===3&&e.reps.every(r=>integer(r,1,999))&&groupText(e.group)&&(e.optional===undefined||typeof e.optional==='boolean')&&(e.progression===undefined||validateProgression(e.progression));
 const set=(s,unit)=>s&&text(s.id)&&finite(s.weight,0,10000)&&integer(s.reps,1,999)&&finite(s.date,0,1e15)&&(s.load===undefined||d.version===2&&validateLoad(s.load,s.weight,unit))&&(s.performance===undefined||validatePerformance(s.performance))&&(s.progressionTarget===undefined||validateProgressionTarget(s.progressionTarget));
 const movement=m=>m&&ex(m.exercise)&&ids(m.sets)&&m.sets.every(s=>set(s,m.exercise.unit))&&(m.overrideWeight==null||finite(m.overrideWeight,0,10000))&&typeof m.skipped==='boolean';
 const session=s=>s&&text(s.id)&&text(s.planID)&&text(s.name)&&finite(s.started,0,1e15)&&(s.ended==null||finite(s.ended,s.started,1e15))&&typeof s.note==='string'&&s.note.length<=10000&&ids(s.movements)&&s.movements.every(movement)&&(s.loadSchemaVersion===undefined||d.version===2&&s.loadSchemaVersion===1&&validateSnapshot(s.bodyWeightSnapshot)&&s.movements.every(m=>m.sets.every(set=>set.load)));
 if(!d||d.format!=='rainlift-web'||![1,2].includes(d.version)||!ids(d.plans)||!d.plans.every(p=>text(p.name)&&ids(p.exercises)&&p.exercises.every(ex)&&dailyPicks(p))||(d.library!==undefined&&(!Array.isArray(d.library)||!ids(d.library)||!d.library.every(ex)))||!ids(d.history)||!d.history.every(s=>session(s)&&s.ended!=null)||(d.deletedHistory!==undefined&&(!Array.isArray(d.deletedHistory)||!d.deletedHistory.every(entry=>entry&&session(entry.session)&&entry.session.ended!=null&&finite(entry.deletedAt,0,1e15))))||(d.active!=null&&(!session(d.active)||d.active.ended!=null))||!ids([...d.history,...(d.deletedHistory??[]).map(entry=>entry.session),...(d.active?[d.active]:[])]))throw Error('备份格式或训练数据不正确，原记录未改变。');
 if(d.effortDisplay!==undefined&&!EFFORT_DISPLAYS.includes(d.effortDisplay))throw Error('强度显示偏好无效。');
 if(d.rest!=null&&(!text(d.rest.setID)||!text(d.rest.name)||!finite(d.rest.end,0,1e15)||!d.active?.movements.some(m=>m.sets.some(s=>s.id===d.rest.setID))))throw Error('备份中的休息计时无效。');
 return d;
}
export function parseBackup(raw){
 let d=JSON.parse(raw);
 if(!d.format&&d.version===1){
  const swiftDate=x=>(x+978307200)*1000;
  d.format='rainlift-web';d.active??=null;d.rest??=null;
  if(d.deletedHistory!==undefined){if(!Array.isArray(d.deletedHistory))throw Error('备份格式或训练数据不正确，原记录未改变。');for(const entry of d.deletedHistory){if(!entry?.session)throw Error('备份格式或训练数据不正确，原记录未改变。');entry.deletedAt=swiftDate(entry.deletedAt);}}
  for(const session of [...d.history,...(d.deletedHistory??[]).map(entry=>entry.session),...(d.active?[d.active]:[])]){
   session.started=swiftDate(session.started);session.ended=session.ended==null?null:swiftDate(session.ended);session.note??='';
   for(const m of session.movements){m.skipped??=false;for(const s of m.sets)s.date=swiftDate(s.date);}
  }
  if(d.rest)d.rest.end=swiftDate(d.rest.end);
 }
 validate(d);return d;
}
const currentReferences=(d,id)=>[...(d.library??[]),...d.plans.flatMap(p=>p.exercises),...(d.active?.movements.map(m=>m.exercise)??[])].filter(e=>e.id===id);
const allReferences=(d,id)=>[...currentReferences(d,id),...d.history.flatMap(s=>s.movements.map(m=>m.exercise)).filter(e=>e.id===id)];
// The library is the master list of movements: definitions created inside it,
// plus every definition currently referenced by a plan or the live session.
// Conflicted legacy IDs keep one row per name until the user resolves them.
export function libraryExercises(d){
 const seen=new Set();
 return [...d.plans.flatMap(p=>p.exercises),...(d.active?.movements.map(m=>m.exercise)??[]),...(d.library??[])].filter(e=>{
  const key=identityConflict(d,e.id)?JSON.stringify([e.id,e.name]):e.id;
  return !seen.has(key)&&seen.add(key);
 });
}
export function putLibraryExercise(d,e){
 // Fixed-vs-daily belongs to the plan, never to the shared library row, so a
 // definition cloned out of a plan cannot smuggle its slot into the library.
 const row=structuredClone(e);delete row.optional;
 const library=d.library??=[],index=library.findIndex(x=>x.id===e.id);
 if(index<0)library.push(row);else library[index]=row;
}
// Deleted snapshots are retained for recovery, but do not prove live aliases or
// contribute recommendations. Explicit identity splits still update their IDs.
const allStoredReferences=(d,id)=>[...allReferences(d,id),...(d.deletedHistory??[]).flatMap(entry=>entry.session.movements.map(m=>m.exercise)).filter(e=>e.id===id)];
export function identityNames(d,id){return [...new Set(currentReferences(d,id).map(e=>e.name))];}
export const exerciseGroupLabel=e=>typeof e?.group==='string'&&e.group.trim()?e.group.trim():null;
export function normalizeGroupName(value){
 const name=String(value??'').trim().replace(/\s+/g,' ');
 if(!name)return null;
 if(name.length>24)throw Error('主类名称请控制在 24 字以内。');
 return name;
}
// Custom categories are derived from the labels in active use, so there is no
// separate list to create, sync or delete.
export function usedExerciseGroups(d){
 const used=[...new Set([...(d.library??[]),...d.plans.flatMap(p=>p.exercises),...(d.active?.movements.map(m=>m.exercise)??[])].map(exerciseGroupLabel).filter(Boolean))];
 const custom=used.filter(name=>!EXERCISE_GROUPS.includes(name)).sort((a,b)=>a.localeCompare(b,'zh-CN'));
 return [...EXERCISE_GROUPS,...custom];
}
// A category belongs to the exercise identity: the library, plans and the
// active session follow it, while recorded history keeps the label that was in
// force then.
export function syncExerciseGroup(d,id,group){
 if(identityConflict(d,id))throw Error('请先整理这个动作的旧历史关联。');
 const refs=currentReferences(d,id);
 for(const x of refs){if(group===null)delete x.group;else x.group=group;}
 return refs.length;
}
// Renames follow the same live references; completed sessions stay snapshots.
export function syncExerciseName(d,e){
 if(identityConflict(d,e.id))throw Error('请先整理这个动作的旧历史关联。');
 const refs=currentReferences(d,e.id),names=[...new Set([e.name,...(e.knownNames??[]),...refs.flatMap(x=>[x.name,...(x.knownNames??[])])])];
 for(const x of refs){x.name=e.name;x.knownNames=[...names];}
 if(d.rest&&d.active?.movements.some(m=>m.exercise.id===e.id&&m.sets.some(s=>s.id===d.rest.setID)))d.rest.name=e.name;
}
export const planFixedExercises=p=>(p?.exercises??[]).filter(e=>!e.optional);
export const planOptionalExercises=p=>(p?.exercises??[]).filter(e=>e.optional);
export function dayOverrides(plan,now=Date.now()){
 const daily=plan?.daily;
 return daily?.date===dayKey(now)&&daily.overrides?daily.overrides:{};
}
export function daySkipFixed(plan,now=Date.now()){
 const daily=plan?.daily;
 return daily?.date===dayKey(now)&&Array.isArray(daily.skipFixed)?daily.skipFixed:[];
}
// Today's target/reps/weight can differ from the plan without editing it.
const withOverride=(e,override)=>{
 const copy=structuredClone(e);
 if(!override)return copy;
 if(override.target!==undefined)copy.target=override.target;
 if(override.reps!==undefined)copy.reps=[...override.reps];
 if(override.weight!==undefined)copy.weight=override.weight;
 if(override.rest!==undefined)copy.rest=override.rest;
 return copy;
};
// Today's picks resolve by identity: the plan's own copy wins so its weight and
// rest settings carry, otherwise the library definition is used. A pick whose
// movement was deleted simply drops out.
export function dailyExercises(d,plan,now=Date.now()){
 const stored=plan?.daily,ids=stored?.date===dayKey(now)&&Array.isArray(stored.ids)?stored.ids:[];
 const fixed=new Set(planFixedExercises(plan).map(e=>e.id)),byID=new Map();
 for(const e of libraryExercises(d))if(!fixed.has(e.id))byID.set(e.id,e);
 for(const e of planOptionalExercises(plan))byID.set(e.id,e);
 return [...new Set(ids)].map(id=>byID.get(id)).filter(Boolean);
}
export function todayExercises(d,plan,now=Date.now()){
 const seen=new Set(),overrides=dayOverrides(plan,now),skip=new Set(daySkipFixed(plan,now));
 return [...planFixedExercises(plan).filter(e=>!skip.has(e.id)),...dailyExercises(d,plan,now)].filter(e=>!seen.has(e.id)&&seen.add(e.id)).map(e=>withOverride(e,overrides[e.id]));
}
// The single writer for a day's picks; an empty selection stores nothing.
export function pickDailyExercises(d,plan,ids,now=Date.now()){
 const fixed=new Set(planFixedExercises(plan).map(e=>e.id)),
  valid=new Set([...planOptionalExercises(plan).map(e=>e.id),...libraryExercises(d).map(e=>e.id)]);
 const list=[...new Set(ids)].filter(id=>!fixed.has(id)&&valid.has(id)),
  skipped=daySkipFixed(plan,now).filter(id=>fixed.has(id)),
  kept={};
 for(const [id,value] of Object.entries(dayOverrides(plan,now)))if(fixed.has(id)||list.includes(id))kept[id]=structuredClone(value);
 if(list.length||Object.keys(kept).length||skipped.length)plan.daily={date:dayKey(now),ids:list,...(skipped.length?{skipFixed:skipped}:{}),...(Object.keys(kept).length?{overrides:kept}:{})};else delete plan.daily;
 return list;
}
// Apply an AI recommendation: plan-optional and library ids become today's picks;
// overrides may target fixed movements. skipFixed hides fixed movements for today
// only; the plan itself is never rewritten.
export function applyDayPlan(d,plan,{ids=[],overrides={},skipFixed=[]}={},now=Date.now()){
 const fixed=planFixedExercises(plan),optional=planOptionalExercises(plan),
  fixedIDs=new Set(fixed.map(e=>e.id)),optionalIDs=new Set(optional.map(e=>e.id)),
  validIDs=new Set([...optionalIDs,...libraryExercises(d).map(e=>e.id)]);
 const list=[...new Set(ids)].filter(id=>!fixedIDs.has(id)&&validIDs.has(id)),
  skipped=[...new Set(skipFixed)].filter(id=>fixedIDs.has(id)),
  allowed=new Set([...fixedIDs,...list]),clean={};
 for(const [id,value] of Object.entries(overrides??{})){
  if(!allowed.has(id))continue;
  if(!overrideValue(value))throw Error('今日组次或重量格式不正确，未应用。');
  const next={};
  if(value.target!==undefined)next.target=value.target;
  if(value.reps!==undefined)next.reps=[...value.reps];
  if(value.weight!==undefined)next.weight=value.weight;
  if(value.rest!==undefined)next.rest=value.rest;
  if(value.setPlan!==undefined)next.setPlan=value.setPlan.map(set=>({...set}));
  if(Object.keys(next).length)clean[id]=next;
 }
 if(list.length||Object.keys(clean).length||skipped.length)plan.daily={date:dayKey(now),ids:list,...(skipped.length?{skipFixed:skipped}:{}),...(Object.keys(clean).length?{overrides:clean}:{})};else delete plan.daily;
 return {ids:list,overrides:clean,skipFixed:skipped};
}
export function clearDayOverrides(plan,now=Date.now()){
 if(plan?.daily?.date!==dayKey(now))return false;
 if(!plan.daily.overrides)return false;
 delete plan.daily.overrides;
 if(!plan.daily.ids?.length&&!plan.daily.skipFixed?.length)delete plan.daily;
 return true;
}
export function restoreDayFixed(plan,id,now=Date.now()){
 if(plan?.daily?.date!==dayKey(now)||!Array.isArray(plan.daily.skipFixed))return false;
 const next=plan.daily.skipFixed.filter(fixedID=>fixedID!==id);
 if(next.length===plan.daily.skipFixed.length)return false;
 if(next.length)plan.daily.skipFixed=next;else delete plan.daily.skipFixed;
 if(!plan.daily.ids?.length&&!plan.daily.overrides&&!plan.daily.skipFixed)delete plan.daily;
 return true;
}
export function clearDaySkipFixed(plan,now=Date.now()){
 if(plan?.daily?.date!==dayKey(now)||!plan.daily.skipFixed?.length)return false;
 delete plan.daily.skipFixed;
 if(!plan.daily.ids?.length&&!plan.daily.overrides)delete plan.daily;
 return true;
}
// Different historical names can be rename snapshots. Concurrent definitions
// need an explicit alias lineage before they can safely share recommendations.
export function identityConflict(d,id){
 const references=allReferences(d,id),linked=names=>{
  if(names.length<2)return true;
  const reached=new Set([names[0]]);let changed=true;
  while(changed){changed=false;for(const e of references){const aliases=[e.name,...(e.knownNames??[])];if(aliases.some(name=>reached.has(name)))for(const name of aliases)if(!reached.has(name)){reached.add(name);changed=true;}}}
  return names.every(name=>reached.has(name));
 };
 const planNames=[...new Set(d.plans.flatMap(p=>p.exercises).filter(e=>e.id===id).map(e=>e.name))];
 const activeNames=[...new Set((d.active?.movements??[]).filter(m=>m.exercise.id===id).map(m=>m.exercise.name))];
 return !linked(planNames)||!linked(activeNames);
}
// Resolution is explicit: only exact current names get new identities. A legacy
// snapshot with an unrecognized name retains its original, unresolved identity.
export function splitExerciseIdentity(d,id){
 if(!identityConflict(d,id))return [];
 const mappings=identityNames(d,id).map(name=>({name,id:uid()})),byName=new Map(mappings.map(e=>[e.name,e.id]));
 for(const e of allStoredReferences(d,id))if(byName.has(e.name))e.id=byName.get(e.name);
 return mappings;
}
export function confirmExerciseIdentity(d,id,canonicalName){
 if(!text(canonicalName))throw Error('请填写有效的动作名称。');
 const current=currentReferences(d,id);if(!current.length)throw Error('找不到该动作。');
 const name=canonicalName.trim(),names=[...new Set([...allReferences(d,id).flatMap(e=>[e.name,...(e.knownNames??[])]),name])];
 for(const e of current){e.name=name;e.knownNames=[...names];}
 if(d.rest&&d.active?.movements.some(m=>m.exercise.id===id&&m.sets.some(s=>s.id===d.rest.setID)))d.rest.name=name;
 return {id,name};
}
export function reviseExercise(d,original,changes,mode='rename'){
 if(!['rename','new'].includes(mode))throw Error('动作编辑类型不正确。');
 if(identityConflict(d,original.id))throw Error('这个编号关联了多个动作，请先确认历史归属，再修改动作。');
 const updated={...original,...changes,id:original.id};
 if(mode==='new')return {...updated,id:uid(),knownNames:[updated.name]};
 if(updated.name!==original.name){
  const references=[...(d.library??[]),...d.plans.flatMap(p=>p.exercises),...d.history.flatMap(s=>s.movements.map(m=>m.exercise)),...(d.active?.movements.map(m=>m.exercise)??[])].filter(e=>e.id===original.id);
  updated.knownNames=[...new Set([...references.flatMap(e=>[...(e.knownNames??[]),e.name]),...(original.knownNames??[]),original.name,updated.name])];
 }
 return updated;
}
export function previous(d,id,unit=null){if(identityConflict(d,id))return;return [...d.history].sort((a,b)=>b.started-a.started).flatMap(s=>s.movements).find(m=>m.exercise.id===id&&m.sets.length&&(unit===null||m.exercise.unit===unit));}
export function suggested(d,m){return m.overrideWeight??previous(d,m.exercise.id,m.exercise.unit)?.sets[m.sets.length]?.weight??m.sets.at(-1)?.weight??m.exercise.weight;}
// A session is the plan's fixed movements plus whatever was picked for today.
export function start(d,planID,snapshot){if(d.active)throw Error('请先结束当前训练。');const p=d.plans.find(p=>p.id===planID),movements=todayExercises(d,p);if(!movements.length)throw Error('请先添加动作。');d.active={id:uid(),planID:p.id,name:p.name,started:Date.now(),ended:null,note:'',movements:movements.map(e=>({id:uid(),exercise:e,sets:[],skipped:false}))};if(snapshot){validateSnapshot(snapshot);d.version=2;d.active.loadSchemaVersion=1;d.active.bodyWeightSnapshot=structuredClone(snapshot);}}
export function record(d,id,reps,weight,timed=true,now=Date.now(),load,performance){
 const m=d.active?.movements.find(m=>m.id===id);
 if(!m)throw Error('请先选择动作。');
 if(!integer(reps,1,999)||!finite(weight,0,10000))throw Error('请填写有效重量和次数。');
 const s={id:uid(),weight,reps,date:now};
 if(load){validateLoad(load,weight,m.exercise.unit);s.load=structuredClone(load);}
 else if(d.active.loadSchemaVersion===1)throw Error('新版训练需要明确的组负重模式。');
 if(performance!==undefined)setPerformance(s,performance);
 const target=progressionTarget(m.exercise);
 if(target){validateProgressionTarget(target);s.progressionTarget=target;}
 if(load)d.version=2;
 m.sets.push(s);
 m.skipped=false;
 if(timed)d.rest={setID:s.id,name:m.exercise.name,end:now+m.exercise.rest*1000};
 return s;
}
export function findSet(d,{sessionID,movementID,setID}){
 const session=d.active?.id===sessionID?d.active:d.history.find(s=>s.id===sessionID);
 const movement=session?.movements.find(m=>m.id===movementID),set=movement?.sets.find(s=>s.id===setID);
 if(!set)throw Error('找不到这组记录，请重新打开训练后操作。');
 return {movement,set};
}
export function removeSet(d,mid,sid,sessionID=null){const session=sessionID?d.history.find(s=>s.id===sessionID):d.active;const m=session?.movements.find(m=>m.id===mid);if(!m)throw Error('找不到该动作。');m.sets=m.sets.filter(s=>s.id!==sid);if(d.rest?.setID===sid)d.rest=null;}
export function deleteHistory(d,sessionID,now=Date.now()){
 const index=d.history.findIndex(s=>s.id===sessionID);if(index<0)throw Error('找不到这次历史训练，可能已删除。');
 if(!finite(now,0,1e15))throw Error('删除时间无效，原记录未改变。');
 const session=d.history[index];if(session.ended==null||(d.deletedHistory??[]).some(entry=>entry.session.id===sessionID))throw Error('这次训练的记录冲突，原记录未改变。');
 d.history.splice(index,1);(d.deletedHistory??=[]).unshift({session,deletedAt:now});return session;
}
export function restoreHistory(d,sessionID){
 const index=(d.deletedHistory??[]).findIndex(entry=>entry.session.id===sessionID);if(index<0)throw Error('找不到这次已删除训练，可能已恢复。');
 const {session}=d.deletedHistory[index];if(d.history.some(s=>s.id===sessionID)||d.active?.id===sessionID)throw Error('已存在相同编号的训练，无法恢复，原记录未改变。');
 const before=d.history.findIndex(s=>s.started<session.started);d.history.splice(before<0?d.history.length:before,0,session);
 d.deletedHistory.splice(index,1);if(!d.deletedHistory.length)delete d.deletedHistory;return session;
}
export function finish(d){
 if(!d.active)throw Error('没有进行中的训练。');
 const session=structuredClone(d.active);session.ended=Date.now();
 session.movements=session.movements.filter(m=>m.sets.length>0);
 if(session.movements.length)d.history.unshift(session);
 d.active=null;d.rest=null;
}
export const remaining=(rest,now=Date.now())=>rest?Math.max(0,Math.ceil((rest.end-now)/1000)):0;
export class Repository{
 constructor(storage){this.storage=storage;this.writable=true;this.raw=null;this.key=KEY;try{this.key=storage.getItem(TRAINING_V2_KEY)!==null?TRAINING_V2_KEY:KEY;const raw=storage.getItem(this.key);this.raw=raw;this.db=raw?validate(JSON.parse(raw)):initial();}catch(e){this.db={format:'rainlift-web',version:1,plans:[],history:[],active:null,rest:null};this.writable=false;this.loadError='无法读取本地记录。为避免覆盖原数据，已停止写入。请先导出原始文件，或从备份恢复。';}}
 assertCurrent(){if((this.key===KEY&&this.storage.getItem(TRAINING_V2_KEY)!==null)||this.storage.getItem(this.key)!==this.raw)throw Error('训练已被其他页面修改，请重新打开后操作。');}
 change(fn){
  if(!this.writable)throw Error(this.loadError);this.assertCurrent();
  const next=structuredClone(this.db),result=fn(next);validate(next);
  // Removing a plan or ending a workout must not silently make an unresolved
  // shared ID look valid again. Only the explicit repair path can resolve it.
  const ids=new Set([...(this.db.library??[]).map(e=>e.id),...this.db.plans.flatMap(p=>p.exercises.map(e=>e.id)),...(this.db.active?.movements.map(m=>m.exercise.id)??[])]);
  for(const id of ids)if(identityConflict(this.db,id)&&!identityConflict(next,id))throw Error('请先整理旧动作的历史归属，再移除动作、删除计划或结束训练。');
  const raw=JSON.stringify(next);const key=this.key===TRAINING_V2_KEY||next.version===2?TRAINING_V2_KEY:KEY;this.storage.setItem(key,raw);this.key=key;this.raw=raw;this.db=next;return result;
 }
 repairIdentity(fn){
  if(!this.writable)throw Error(this.loadError);this.assertCurrent();
  const next=structuredClone(this.db),result=fn(next);validate(next);const serialized=JSON.stringify(next);
  if(this.storage.getItem(KEY+'.before-identity-repair')==null)this.storage.setItem(KEY+'.before-identity-repair',this.storage.getItem(this.key)??JSON.stringify(this.db));
  this.storage.setItem(this.key,serialized);this.raw=serialized;this.db=next;return result;
 }
 restore(d){validate(d);this.assertCurrent();const old=this.storage.getItem(this.key);if(old)this.storage.setItem(KEY+'.before-restore',old);const raw=JSON.stringify(d);const key=this.key===TRAINING_V2_KEY||d.version===2?TRAINING_V2_KEY:KEY;this.storage.setItem(key,raw);this.key=key;this.raw=raw;this.db=d;this.writable=true;this.loadError=null;}
}
