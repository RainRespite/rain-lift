import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,dayKey} from '../dist/data.js';
import {AI_DAY_KEY,parseDayRecommendation,readDayDraft,writeDayDraft,clearDayDraft,reconcileDayDraft,dayApplyPayload,toggleDayExercise,updateDayExercise} from '../dist/ai-day.js';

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
const json=value=>JSON.stringify(value);

test('strict JSON is parsed into fixed and optional rows in plan order',()=>{
 const {plan,fixed,second,optional}=fixture();
 const text='```json\n'+json({summary:'今天这样练',exercises:[
  {id:fixed.id,sets:4,reps:[6,7,8],weight:42.5,why:'加一点'},
  {id:optional.id,sets:2,reps:[10,11,12],weight:10,why:'收尾'},
  {id:'unknown-id',sets:3,reps:[1,2,3],weight:1}
 ]})+'\n```';
 const result=parseDayRecommendation(text,plan,{now:NOW});
 assert.equal(result.summary,'今天这样练');
 assert.equal(result.ignored,1);
 assert.deepEqual(result.exercises.map(row=>row.id),[fixed.id,second.id,optional.id]);
 assert.equal(result.exercises[0].fixed,true);
 assert.deepEqual(result.exercises[0].reps,[6,7,8]);
 assert.equal(result.exercises[0].weight,42.5);
 assert.equal(result.exercises[1].why,'按计划保留');
 assert.equal(result.exercises[1].sets,second.target);
 assert.equal(result.exercises[2].fixed,false);
 assert.equal(result.exercises[2].include,true);
});

test('missing fixed actions are filled from the plan and invalid numbers fall back safely',()=>{
 const {plan,fixed,second,optional}=fixture();
 const result=parseDayRecommendation(json({exercises:[
  {id:fixed.id,sets:0,reps:[8,8,8],weight:-1},
  {id:optional.id,sets:2,reps:[10,11,12],weight:10}
 ]}),plan,{now:NOW});
 assert.deepEqual(result.exercises.map(row=>row.id),[fixed.id,second.id,optional.id]);
 const first=result.exercises[0];
 assert.equal(first.sets,fixed.target);
 assert.deepEqual(first.reps,fixed.reps);
 assert.equal(first.weight,fixed.weight);
 assert.equal(result.exercises[1].why,'按计划保留');
});

test('science rules hold weight and trim optional sets after the model answers',()=>{
 const {plan,fixed,optional}=fixture();
 const science={
  readiness:{status:'low',reasons:['睡眠 5.5 小时'],signals:{}},
  evidence:{[fixed.id]:{suggest:{baseWeight:20,basis:'最近 20kg×10；保持'}}},
  groups:{},notes:['恢复信号偏低：不加重，可选动作各减 1 组']
 };
 const draft=parseDayRecommendation(json({summary:'今天这样练',exercises:[
  {id:fixed.id,sets:4,reps:[8,9,10],weight:40,why:'冲一把'},
  {id:optional.id,sets:3,reps:[10,11,12],weight:10,why:'补容量'}
 ]}),plan,{now:NOW,science});
 assert.equal(draft.exercises.find(row=>row.id===fixed.id).weight,20);
 assert.equal(draft.exercises.find(row=>row.id===optional.id).sets,2);
 assert.ok(draft.notes.some(note=>/恢复/.test(note)));
});

test('science evidence clamps wild sets and weight even without the legacy evidence argument',()=>{
 const {plan,fixed}=fixture();
 const science={readiness:{status:'normal',reasons:[],signals:{}},evidence:{[fixed.id]:{suggest:{sets:3,weight:42.5,baseWeight:40,step:2.5,mode:'external'}}},groups:{},notes:[]};
 const draft=parseDayRecommendation(json({exercises:[{id:fixed.id,sets:9,reps:[6,7,8],weight:80,why:'冲一把'}]}),plan,{now:NOW,science});
 assert.equal(draft.exercises[0].sets,3);
 assert.equal(draft.exercises[0].weight,42.5);
});

test('optional actions omitted by AI stay out of today while all fixed stay in',()=>{
 const {plan,fixed,second}=fixture();
 const result=parseDayRecommendation(json({summary:'只练固定',exercises:[{id:fixed.id,sets:5,reps:[5,5,5],weight:50}]}),plan,{now:NOW});
 assert.deepEqual(result.exercises.map(row=>row.id),[fixed.id,second.id]);
 assert.equal(result.exercises.some(row=>!row.fixed),false);
 const payload=dayApplyPayload(result);
 assert.deepEqual(payload.ids,[]);
 assert.deepEqual(Object.keys(payload.overrides).sort(),[fixed.id,second.id].sort());
});

test('row toggles and edits stay local to the recommendation',()=>{
 const {plan,fixed,optional}=fixture();
 const result=parseDayRecommendation(json({exercises:[{id:fixed.id},{id:optional.id}]}),plan,{now:NOW});
 assert.throws(()=>toggleDayExercise(result,fixed.id),/固定动作/);
 toggleDayExercise(result,optional.id);
 assert.equal(result.exercises.find(row=>row.id===optional.id).include,false);
 updateDayExercise(result,fixed.id,{sets:6,reps:[4,5,6],weight:55});
 assert.equal(result.exercises[0].sets,6);
 assert.throws(()=>updateDayExercise(result,fixed.id,{sets:0}),/组数/);
 assert.throws(()=>updateDayExercise(result,fixed.id,{reps:[5,5,5]}),/次数/);
 assert.throws(()=>updateDayExercise(result,fixed.id,{weight:-1}),/重量/);
 assert.throws(()=>updateDayExercise(result,'missing',{sets:3}),/找不到/);
});

test('recommendations persist only for the same plan and day',()=>{
 const {plan}=fixture(),storage=new Memory();
 const draft=parseDayRecommendation(json({summary:'A',exercises:[]}),plan,{now:NOW});
 writeDayDraft(storage,draft);
 assert.equal(JSON.parse(storage.getItem(AI_DAY_KEY)).summary,'A');
 assert.equal(readDayDraft(storage,plan,{now:NOW}).summary,'A');
 assert.equal(readDayDraft(storage,plan,{now:NOW+DAY}),null);
 assert.equal(readDayDraft(storage,{...plan,id:'other'},{now:NOW}),null);
 clearDayDraft(storage);
 assert.equal(readDayDraft(storage,plan,{now:NOW}),null);
});

test('a stale draft is reconciled with the current plan instead of applying unknown ids',()=>{
 const {plan,fixed,optional}=fixture();
 const draft=parseDayRecommendation(json({exercises:[{id:fixed.id},{id:optional.id}]}),plan,{now:NOW});
 plan.exercises=plan.exercises.filter(item=>item.id!==optional.id);
 const added=exercise('新固定动作',30);
 plan.exercises.push(added);
 const reconciled=reconcileDayDraft(draft,plan,{now:NOW});
 assert.deepEqual(reconciled.exercises.map(row=>row.id),[fixed.id,plan.exercises[1].id,added.id]);
 assert.equal(reconciled.exercises.at(-1).why,'按计划保留');
 assert.equal(reconciled.exercises.some(row=>row.id===optional.id),false);
});

test('empty plans and non-JSON answers are explicit errors',()=>{
 const {plan}=fixture();
 assert.throws(()=>parseDayRecommendation(json({exercises:[]}),{...plan,exercises:[]},{now:NOW}),/还没有动作/);
 assert.throws(()=>parseDayRecommendation('今天建议练胸',plan,{now:NOW}),/JSON/);
 assert.throws(()=>parseDayRecommendation('{"exercises": [}',plan,{now:NOW}),/无法解析/);
 assert.equal(dayKey(NOW),'2026-11-29');
});
