import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,putLibraryExercise,validate,start,todayExercises,dailyExercises,applyDayPlan,pickDailyExercises,daySkipFixed,restoreDayFixed,clearDaySkipFixed,clearDayOverrides,dayKey} from '../dist/data.js';
import {reconcileDayDraft,readDayDraft,writeDayDraft,dayApplyPayload} from '../dist/ai-day.js';
import {buildLocalDayDraft} from '../dist/day-plan-engine.js';

const NOW=Date.parse('2026-12-22T12:00:00+08:00');
const DAY=864e5;
class Memory{
 values=new Map();
 getItem(key){return this.values.get(key)??null;}
 setItem(key,value){this.values.set(key,String(value));}
 removeItem(key){this.values.delete(key);}
}
function fixture(){
 const d=initial(),plan=d.plans[0];
 plan.exercises.forEach(item=>item.group='胸');
 plan.exercises[2].optional=true;
 const [a,b,c]=plan.exercises;
 const press=exercise('器械上胸',30,[8,10,12]),fly=exercise('哑铃飞鸟',10,[12,15,20]);
 press.group='胸';press.step=2.5;fly.group='胸';
 putLibraryExercise(d,press);putLibraryExercise(d,fly);
 return {d,plan,a,b,c,press,fly};
}

test('library picks can skip fixed movements for today without changing the plan',()=>{
 const {d,plan,a,b,press,fly}=fixture();
 const payload={ids:[press.id,fly.id],overrides:{[press.id]:{target:4,weight:32.5},[fly.id]:{target:3,weight:10}},skipFixed:[a.id,b.id]};
 const result=applyDayPlan(d,plan,payload,NOW);
 assert.deepEqual(result.ids,[press.id,fly.id]);
 assert.deepEqual(result.skipFixed,[a.id,b.id]);
 assert.deepEqual(daySkipFixed(plan,NOW),[a.id,b.id]);
 assert.deepEqual(todayExercises(d,plan,NOW).map(item=>item.name),[press.name,fly.name]);
 assert.deepEqual(dailyExercises(d,plan,NOW).map(item=>item.name),[press.name,fly.name]);
 assert.equal(plan.exercises[0].optional,undefined,'固定计划本身没有被改写');
 validate(d);
 start(d,plan.id);
 assert.deepEqual(d.active.movements.map(item=>item.exercise.name),[press.name,fly.name]);
});

test('skipped fixed movements can be restored one by one or all at once',()=>{
 const {d,plan,a,b,press}=fixture();
 applyDayPlan(d,plan,{ids:[press.id],overrides:{[press.id]:{target:3}},skipFixed:[a.id,b.id]},NOW);
 assert.equal(restoreDayFixed(plan,a.id,NOW),true);
 assert.deepEqual(daySkipFixed(plan,NOW),[b.id]);
 assert.deepEqual(todayExercises(d,plan,NOW).map(item=>item.name),[a.name,press.name]);
 assert.equal(restoreDayFixed(plan,'missing',NOW),false);
 pickDailyExercises(d,plan,[press.id],NOW);
 assert.deepEqual(daySkipFixed(plan,NOW),[b.id],'manual picks keep today\'s skipped fixed movements');
 assert.equal(clearDaySkipFixed(plan,NOW),true);
 assert.deepEqual(daySkipFixed(plan,NOW),[]);
 assert.equal(clearDayOverrides(plan,NOW),true);
 assert.deepEqual(plan.daily,{date:dayKey(NOW),ids:[press.id]});
});

test('local library drafts are deterministic, pick the most overdue candidates and skip unselected fixed actions',()=>{
 const {d,plan,a,b,press,fly}=fixture();
 const recent={id:'recent',planID:plan.id,name:'胸',started:NOW-2*DAY,ended:NOW-2*DAY+3600000,note:'',movements:[{id:'m1',exercise:press,skipped:false,sets:[{id:'s1',weight:30,reps:10,date:NOW-2*DAY,performance:{schemaVersion:1,setType:'normal',toFailure:false,effort:null}}]}]};
 d.history=[recent];
 const candidates=[press,fly];
 const draft=buildLocalDayDraft(d,plan,{mode:'library',group:'胸',candidates,count:2,now:NOW,readinessStatus:'unknown'});
 assert.equal(draft.version,2);
 assert.equal(draft.source,'local');
 assert.equal(draft.mode,'library');
 assert.equal(draft.group,'胸');
 assert.deepEqual(draft.exercises.map(row=>row.id),[fly.id,press.id],'untrained exercise is picked before the recently trained one');
 assert.equal(draft.exercises[0].source,'library');
 assert.equal(draft.exercises[0].setPlan.length>=2,true);
 assert.match(draft.exercises[0].why,/历史不足/);
 assert.deepEqual(draft.skipFixed,[a.id,b.id]);
 assert.ok(draft.notes.some(note=>/跳过固定动作/.test(note)));
 assert.deepEqual(buildLocalDayDraft(d,plan,{mode:'library',group:'胸',candidates,count:2,now:NOW,readinessStatus:'unknown'}),draft);

 const limited=buildLocalDayDraft(d,plan,{mode:'library',group:'胸',candidates:[press,fly],count:1,now:NOW,readinessStatus:'unknown'});
 assert.deepEqual(limited.exercises.map(row=>row.id),[fly.id]);
 const storage=new Memory();
 writeDayDraft(storage,draft);
 const read=readDayDraft(storage,plan,{training:d,now:NOW});
 assert.equal(read.exercises.length,2);
 const payload=dayApplyPayload(read);
 assert.deepEqual(payload.ids,[fly.id,press.id]);
 assert.deepEqual(payload.skipFixed,[a.id,b.id]);
 applyDayPlan(d,plan,payload,NOW);
 assert.deepEqual(todayExercises(d,plan,NOW).map(item=>item.id),[fly.id,press.id]);
 assert.equal(plan.daily.overrides[press.id].setPlan.length,read.exercises.find(row=>row.id===press.id).setPlan.length);
 validate(d);
});

test('library drafts reconcile when a chosen candidate disappears from the library',()=>{
 const {d,plan,a,b,press,fly}=fixture();
 const draft=buildLocalDayDraft(d,plan,{mode:'library',group:'胸',candidates:[press,fly],count:2,now:NOW,readinessStatus:'unknown'});
 // ensure both candidates are in the draft regardless of history ordering
 for(const ex of [press,fly])if(!draft.exercises.some(row=>row.id===ex.id))draft.exercises.push({id:ex.id,name:ex.name,unit:ex.unit,fixed:false,source:'library',sets:3,reps:[...ex.reps],weight:ex.weight,why:'从动作库选择',include:true});
 assert.equal(reconcileDayDraft({...draft,format:'rainlift-ai-day',version:2,planID:plan.id,date:dayKey(NOW),mode:'library',group:'胸',count:2,skipFixed:[a.id,b.id]},plan,{training:d,now:NOW}).skipFixed.length,2);
 d.library=d.library.filter(item=>item.id!==fly.id);
 const reconciled=reconcileDayDraft(draft,plan,{training:d,now:NOW});
 assert.equal(reconciled.exercises.some(row=>row.id===fly.id),false);
 assert.ok(reconciled.skipFixed.includes(a.id));
});
