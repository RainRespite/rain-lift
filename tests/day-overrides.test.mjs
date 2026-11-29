import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,dayKey,validate,start,todayExercises,dailyExercises,applyDayPlan,pickDailyExercises,dayOverrides,clearDayOverrides,planFixedExercises} from '../dist/data.js';

const DAY=864e5;
const NOW=Date.now();
function fixture(){
 const d=initial(),plan=d.plans[0];
 plan.exercises[2].optional=true;
 return {d,plan,fixed:plan.exercises[0],second:plan.exercises[1],optional:plan.exercises[2]};
}

test('AI day plan applies optional picks and today-only targets without touching the plan',()=>{
 const {d,plan,fixed,second,optional}=fixture(),baseWeight=fixed.weight;
 const result=applyDayPlan(d,plan,{ids:[second.id,optional.id,'unknown'],overrides:{
  [fixed.id]:{target:4,reps:[6,7,8],weight:45},
  [optional.id]:{target:2,reps:[10,11,12],weight:10}
 }},NOW);
 assert.deepEqual(result.ids,[optional.id],'固定动作和未知编号不进入当日勾选');
 assert.deepEqual(dailyExercises(d,plan,NOW).map(item=>item.name),[optional.name]);
 assert.deepEqual(d.plans[0].daily,{date:dayKey(NOW),ids:[optional.id],overrides:{
  [fixed.id]:{target:4,reps:[6,7,8],weight:45},
  [optional.id]:{target:2,reps:[10,11,12],weight:10}
 }});
 const today=todayExercises(d,plan,NOW);
 assert.deepEqual(today.map(item=>item.name),[fixed.name,second.name,optional.name]);
 assert.equal(today[0].target,4);
 assert.deepEqual(today[0].reps,[6,7,8]);
 assert.equal(today[0].weight,45);
 assert.equal(today.at(-1).target,2);
 assert.equal(plan.exercises[0].weight,baseWeight,'固定计划本身没有被改写');
 validate(d);
 start(d,plan.id);
 const active=d.active.movements;
 assert.deepEqual(active.map(item=>item.exercise.name),[fixed.name,second.name,optional.name]);
 assert.equal(active[0].exercise.target,4);
 assert.deepEqual(active[0].exercise.reps,[6,7,8]);
 assert.equal(active[0].exercise.weight,45);
});

test('today overrides expire after the day and never leak into the plan',()=>{
 const {d,plan,fixed,optional}=fixture();
 applyDayPlan(d,plan,{ids:[optional.id],overrides:{[fixed.id]:{target:5,weight:99}}},NOW);
 const tomorrow=todayExercises(d,plan,NOW+DAY);
 assert.deepEqual(tomorrow.map(item=>item.name),planFixedExercises(plan).map(item=>item.name));
 assert.equal(tomorrow[0].target,3);
 assert.equal(tomorrow[0].weight,fixed.weight);
 assert.equal(plan.exercises[0].target,3);
 assert.equal(plan.exercises[0].weight,fixed.weight);
});

test('removing an optional pick keeps fixed overrides and drops that action override',()=>{
 const {d,plan,fixed,optional}=fixture();
 applyDayPlan(d,plan,{ids:[optional.id],overrides:{[fixed.id]:{target:4},[optional.id]:{target:2}}},NOW);
 assert.deepEqual(pickDailyExercises(d,plan,[],NOW),[]);
 assert.deepEqual(plan.daily,{date:dayKey(NOW),ids:[],overrides:{[fixed.id]:{target:4}}});
 assert.equal(todayExercises(d,plan,NOW)[0].target,4);
 pickDailyExercises(d,plan,[optional.id],NOW);
 assert.deepEqual(plan.daily.overrides,{[fixed.id]:{target:4}},'取消后再加回不会恢复旧调整');
 assert.equal(clearDayOverrides(plan,NOW),true);
 assert.deepEqual(plan.daily,{date:dayKey(NOW),ids:[optional.id]});
 assert.equal(clearDayOverrides(plan,NOW),false);
});

test('invalid override shapes are refused before writing and by validation',()=>{
 const {d,plan,fixed}=fixture();
 const before=JSON.stringify(d);
 assert.throws(()=>applyDayPlan(d,plan,{ids:[],overrides:{[fixed.id]:{target:0}}},NOW),/格式不正确/);
 assert.equal(JSON.stringify(d),before);
 assert.throws(()=>applyDayPlan(d,plan,{ids:[],overrides:{[fixed.id]:{reps:[8,8,8]}}},NOW),/格式不正确/);
 for(const overrides of [
  {[fixed.id]:{target:0}},
  {[fixed.id]:{reps:[8,8,8]}},
  {[fixed.id]:{weight:-1}},
  {[fixed.id]:{unknown:1}},
  {[fixed.id]:'x'},
  []
 ]){
  const copy=structuredClone(d);
  copy.plans[0].daily={date:dayKey(NOW),ids:[],overrides};
  assert.throws(()=>validate(copy),/备份格式/);
 }
});

test('an empty AI selection with no overrides stores no daily entry',()=>{
 const {d,plan}=fixture();
 applyDayPlan(d,plan,{ids:[],overrides:{}},NOW);
 assert.equal(plan.daily,undefined);
 assert.deepEqual(dayOverrides(plan,NOW),{});
});
