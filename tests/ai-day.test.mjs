import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,dayKey} from '../dist/data.js';
import {AI_DAY_KEY,readDayDraft,writeDayDraft,clearDayDraft,reconcileDayDraft,dayApplyPayload,toggleDayExercise,updateDayExercise,takeLegacyDayDraft} from '../dist/ai-day.js';

const DAY=864e5;
const NOW=Date.parse('2026-11-29T12:00:00+08:00');
class Memory{
 values=new Map();
 getItem(key){return this.values.get(key)??null;}
 setItem(key,value){this.values.set(key,String(value));}
 removeItem(key){this.values.delete(key);}
}
function fixture(){
 const plan=initial().plans[0];
 plan.exercises[2].optional=true;
 return {plan,fixed:plan.exercises[0],second:plan.exercises[1],optional:plan.exercises[2]};
}
const setPlan=(weight,reps,count=3)=>Array.from({length:count},(_,index)=>({index:index+1,type:'working',weight,reps,rest:120,note:'剩 1 次就停'}));
const rowFor=(exercise,overrides={})=>({
 id:exercise.id,name:exercise.name,unit:exercise.unit,fixed:!exercise.optional,
 source:exercise.optional?'plan':'fixed',sets:3,reps:[...exercise.reps],weight:exercise.weight,rest:exercise.rest,
 setPlan:setPlan(exercise.weight,exercise.reps[1]??exercise.reps[0]),why:'上次打满，升一档',next:'各组全 上限次 就上 一档',
 evidence:[{ref:'ACSM2009',tag:'文献',claim:'能比目标次数多做 1–2 次时，负荷提高 2–10%'}],guardNotes:[],include:true,...overrides
});
function draftFor(plan,exercises,extra={}){
 return {format:'rainlift-ai-day',version:2,source:'local',planID:plan.id,date:dayKey(NOW),createdAt:NOW,
  summary:'今日推荐',planWhy:'本地规则',exercises,exclusions:[],...extra};
}

test('v2 drafts persist only for the same plan and day; legacy v1 drafts are reported and removed',()=>{
 const {plan,fixed}=fixture(),storage=new Memory();
 const draft=draftFor(plan,[rowFor(fixed)]);
 writeDayDraft(storage,draft);
 assert.equal(JSON.parse(storage.getItem(AI_DAY_KEY)).version,2);
 assert.equal(readDayDraft(storage,plan,{now:NOW}).summary,'今日推荐');
 assert.equal(readDayDraft(storage,plan,{now:NOW+DAY}),null);
 assert.equal(readDayDraft(storage,{...plan,id:'other'},{now:NOW}),null);
 assert.equal(takeLegacyDayDraft(storage,plan,{now:NOW}),null,'a v2 draft is not legacy');

 const legacy={format:'rainlift-ai-day',version:1,planID:plan.id,date:dayKey(NOW),createdAt:NOW,summary:'旧AI',exercises:[{id:fixed.id,sets:5}]};
 storage.setItem(AI_DAY_KEY,JSON.stringify(legacy));
 assert.equal(readDayDraft(storage,plan,{now:NOW}),null);
 assert.deepEqual(takeLegacyDayDraft(storage,plan,{now:NOW}),{mode:'plan',group:undefined,count:undefined});
 assert.equal(storage.getItem(AI_DAY_KEY),null);
 storage.setItem(AI_DAY_KEY,JSON.stringify({...legacy,mode:'library',group:'胸',count:4}));
 assert.deepEqual(takeLegacyDayDraft(storage,plan,{now:NOW}),{mode:'library',group:'胸',count:4});
 assert.equal(storage.getItem(AI_DAY_KEY),null);
 storage.setItem(AI_DAY_KEY,'not-json');
 assert.equal(takeLegacyDayDraft(storage,plan,{now:NOW}),null);
 assert.equal(storage.getItem(AI_DAY_KEY),null);
 clearDayDraft(storage);
 assert.equal(storage.getItem(AI_DAY_KEY),null);
});

test('reconcile keeps local fields, drops unknown ids and fills missing fixed rows',()=>{
 const {plan,fixed,second,optional}=fixture();
 const extra=exercise('新固定动作',30);
 plan.exercises.push(extra);
 const draft=draftFor(plan,[rowFor(fixed),rowFor(optional,{fixed:false,include:false})]);
 draft.exercises.push({...rowFor(fixed),id:'unknown-id'});
 const reconciled=reconcileDayDraft(draft,plan,{now:NOW});
 assert.deepEqual(reconciled.exercises.map(row=>row.id),[fixed.id,second.id,extra.id,optional.id]);
 const first=reconciled.exercises.find(row=>row.id===fixed.id);
 assert.equal(first.setPlan.length,3);
 assert.equal(first.setPlan[0].note,'剩 1 次就停');
 assert.equal(first.next,'各组全 上限次 就上 一档');
 assert.equal(first.evidence[0].ref,'ACSM2009');
 assert.equal(reconciled.exercises.find(row=>row.id===optional.id).include,false);
 assert.equal(reconciled.exercises.find(row=>row.id===second.id).why,'按计划保留');
});

test('row toggles, per-set edits and day payload stay local to the recommendation',()=>{
 const {plan,fixed,optional}=fixture();
 const draft=draftFor(plan,[rowFor(fixed),rowFor(optional,{fixed:false})]);
 assert.throws(()=>toggleDayExercise(draft,fixed.id),/固定动作/);
 toggleDayExercise(draft,optional.id);
 assert.equal(draft.exercises.find(row=>row.id===optional.id).include,false);
 toggleDayExercise(draft,optional.id);
 updateDayExercise(draft,optional.id,{setPlan:setPlan(25,8,2)});
 assert.equal(draft.exercises[1].sets,2);
 assert.equal(draft.exercises[1].weight,25);
 assert.throws(()=>updateDayExercise(draft,fixed.id,{sets:0}),/组数/);
 assert.throws(()=>updateDayExercise(draft,fixed.id,{reps:[5,5,5]}),/次数/);
 assert.throws(()=>updateDayExercise(draft,fixed.id,{weight:-1}),/重量/);
 assert.throws(()=>updateDayExercise(draft,'missing',{sets:3}),/找不到/);
 updateDayExercise(draft,optional.id,{sets:2,reps:[10,11,12],weight:12.5});
 const payload=dayApplyPayload(draft);
 assert.ok(payload.ids.includes(optional.id));
 assert.equal(payload.overrides[fixed.id].setPlan.length,3);
 assert.equal(payload.overrides[optional.id].target,2);
});

test('reconcile picks up today\'s newly selected library actions on an existing plan draft',()=>{
 const d=initial(),plan=d.plans[0];
 plan.exercises[2].optional=true;
 const [a,b]=plan.exercises;
 const fly=exercise('哑铃飞鸟',10,[12,15,20]);
 d.library=[fly];
 const draft=draftFor(plan,[rowFor(a),rowFor(b)]);
 plan.daily={date:dayKey(NOW),ids:[fly.id]};
 const reconciled=reconcileDayDraft(draft,plan,{training:d,now:NOW});
 assert.deepEqual(reconciled.exercises.map(row=>row.id),[a.id,b.id,fly.id]);
 assert.equal(reconciled.exercises.at(-1).source,'library');
 assert.equal(reconciled.exercises.at(-1).why,'今日已选');
});

test('library v2 drafts reconcile chosen candidates and skip unselected fixed actions',()=>{
 const d=initial(),plan=d.plans[0];
 plan.exercises[2].optional=true;
 const [a,b,c]=plan.exercises;
 const press=exercise('器械上胸',30,[8,10,12]);
 const fly=exercise('哑铃飞鸟',10,[12,15,20]);
 d.library=[press,fly];
 const draft=draftFor(plan,[
  rowFor(press,{fixed:false,source:'library'}),
  rowFor(fly,{fixed:false,source:'library'})
 ],{mode:'library',group:'胸',count:2,skipFixed:[a.id,b.id]});
 const reconciled=reconcileDayDraft(draft,plan,{training:d,now:NOW});
 assert.deepEqual(reconciled.exercises.map(row=>row.id),[press.id,fly.id]);
 assert.deepEqual(reconciled.skipFixed,[a.id,b.id]);
 const payload=dayApplyPayload(reconciled);
 assert.deepEqual(payload.ids,[press.id,fly.id]);
 assert.deepEqual(payload.skipFixed,[a.id,b.id]);
 d.library=d.library.filter(item=>item.id!==fly.id);
 const narrowed=reconcileDayDraft(draft,plan,{training:d,now:NOW});
 assert.deepEqual(narrowed.exercises.map(row=>row.id),[press.id]);
 assert.deepEqual(narrowed.skipFixed,[a.id,b.id]);
 d.library=d.library.filter(item=>item.id!==press.id);
 assert.equal(reconcileDayDraft(draft,plan,{training:d,now:NOW}),null);
});
