import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,start,record,finish} from '../dist/data.js';
import {setPerformance} from '../dist/performance.js';
import {buildDayDetail,buildDayEvidence} from '../dist/ai-plan.js';
import {parseDayRecommendation} from '../dist/ai-day.js';

const NOW=Date.parse('2026-11-29T12:00:00+08:00');
const DAY=864e5;

function trained(reps,weight,sets=3){
 const d=initial(),plan=d.plans[0];
 plan.exercises=[{...exercise('卧推',weight),progression:{enabled:true,minReps:8,maxReps:12}}];
 start(d,plan.id);
 for(let i=0;i<sets;i++)record(d,d.active.movements[0].id,reps,weight);
 finish(d);
 d.history[0].started=NOW-DAY;d.history[0].ended=NOW-DAY+3600000;
 for(const set of d.history[0].movements[0].sets)set.date=NOW-DAY+1000;
 return {training:d,plan};
}

test('recent working sets drive the next weight and set count',()=>{
 const {training,plan}=trained(12,40);
 const evidence=buildDayEvidence(training,plan,{now:NOW,metadata:{defaultLoadType:'external'}});
 const suggest=evidence[plan.exercises[0].id].suggest;
 assert.equal(suggest.sets,3);
 assert.equal(suggest.weight,42.5);
 assert.equal(suggest.baseWeight,40);
 assert.equal(suggest.step,2.5);
 assert.match(suggest.basis,/加 2\.5kg/);
 assert.equal(evidence[plan.exercises[0].id].recent[0].sets.length,3);
});

test('weights hold when reps are below the top of the range, and no history falls back to the plan',()=>{
 const low=trained(8,40),lowEvidence=buildDayEvidence(low.training,low.plan,{now:NOW,metadata:{defaultLoadType:'external'}});
 const held=lowEvidence[low.plan.exercises[0].id].suggest;
 assert.equal(held.weight,40);
 assert.match(held.basis,/保持/);
 const noHistory=initial(),plan=noHistory.plans[0];
 plan.exercises=[exercise('卧推',40)];
 const empty=buildDayEvidence(noHistory,plan,{now:NOW});
 assert.equal(empty[plan.exercises[0].id].suggest.weight,40);
 assert.equal(empty[plan.exercises[0].id].suggest.sets,3);
 assert.match(empty[plan.exercises[0].id].suggest.basis,/沿用计划/);
});

test('sets near failure hold the weight even at the top of the rep range',()=>{
 const {training,plan}=trained(12,40);
 training.history[0].movements[0].sets[2].performance={schemaVersion:1,setType:'normal',toFailure:false,effort:{kind:'exact',rpe:9},effortBasis:{weight:40,reps:12,bodyWeightKg:null}};
 const suggest=buildDayEvidence(training,plan,{now:NOW,metadata:{defaultLoadType:'external'}})[plan.exercises[0].id].suggest;
 assert.equal(suggest.weight,40);
 assert.match(suggest.basis,/接近力竭/);
});

test('bodyweight-plus-extra evidence suggests extra weight from the stored load',()=>{
 const training=initial(),plan=training.plans[0];
 plan.exercises=[{...exercise('引体',5),step:2.5,progression:{enabled:true,minReps:8,maxReps:12}}];
 const movementExercise=plan.exercises[0];
 const load=extra=>({schemaVersion:1,mode:'bodyweight_plus_extra',unit:'kg',bodyWeightKg:68,extraWeightKg:extra});
 training.history=[{id:'session-1',planID:plan.id,name:plan.name,started:NOW-DAY,ended:NOW-DAY+3600000,note:'',movements:[{id:'movement-1',exercise:movementExercise,skipped:false,sets:[12,12,12].map((reps,index)=>({id:'s'+index,weight:68,reps,date:NOW-DAY+index*1000,load:load(5)}))}]}];
 const suggest=buildDayEvidence(training,plan,{now:NOW})[movementExercise.id].suggest;
 assert.equal(suggest.weight,7.5);
 assert.equal(suggest.baseWeight,5);
 assert.match(suggest.basis,/加 2\.5kg/);
});

test('wild AI numbers are pulled back to the evidence window and fixed rows use the suggestion',()=>{
 const plan={id:'p',name:'p',exercises:[{id:'e1',name:'卧推',unit:'kg',target:3,reps:[8,9,10],weight:40}]};
 const evidence={e1:{suggest:{sets:3,weight:42.5,baseWeight:40,step:2.5,mode:'external'}}};
 const wild=parseDayRecommendation(JSON.stringify({exercises:[{id:'e1',sets:9,reps:[6,7,8],weight:80,why:'冲一把'}]}),plan,{now:NOW,evidence});
 assert.equal(wild.exercises[0].weight,42.5);
 assert.equal(wild.exercises[0].sets,3);
 const missing=parseDayRecommendation(JSON.stringify({summary:'只给结论',exercises:[]}),plan,{now:NOW,evidence});
 assert.equal(missing.exercises[0].weight,42.5);
 assert.equal(missing.exercises[0].sets,3);
 const within=parseDayRecommendation(JSON.stringify({exercises:[{id:'e1',sets:4,reps:[8,9,10],weight:45,why:'到上限'}]}),plan,{now:NOW,evidence});
 assert.equal(within.exercises[0].weight,45);
 assert.equal(within.exercises[0].sets,4);
});

test('day evidence keeps five recent sessions with set counts for the AI',()=>{
 const d=initial(),plan=d.plans[0];
 plan.exercises=[exercise('卧推',40)];
 for(let index=0;index<6;index++){
  start(d,plan.id);
  const movementID=d.active.movements[0].id;
  for(let set=0;set<3;set++)record(d,movementID,10,40);
  finish(d);
  const session=d.history[0];
  session.started=NOW-(index+1)*DAY;
  session.ended=session.started+3600000;
  for(const set of session.movements[0].sets)set.date=session.started+1000;
 }
 const recent=buildDayEvidence(d,plan,{now:NOW,metadata:{defaultLoadType:'external'}})[plan.exercises[0].id].recent;
 assert.equal(recent.length,5);
 assert.equal(recent[0].setCount,3);
 assert.equal(recent[0].sets.length,3);
 assert.match(recent[0].date,/2026-11-\d{2}/);
});

test('rated normal sets stay paired working records in day details',()=>{
 const {training,plan}=trained(10,70,2),movement=training.history[0].movements[0];
 setPerformance(movement.sets[0],{setType:'normal',toFailure:false,effort:{kind:'exact',rpe:10}},true);
 setPerformance(movement.sets[1],{setType:'normal',toFailure:true,effort:{kind:'exact',rpe:10}},true);
 const row=buildDayDetail(training,plan.exercises,{now:NOW})[plan.exercises[0].id].recent[0];
 assert.deepEqual(row.sets.map(set=>set.type),['working','failure']);
 assert.deepEqual(row.sets.map(set=>set.rpe),[10,10]);
});
