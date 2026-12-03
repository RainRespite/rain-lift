import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,putLibraryExercise,validate,start,todayExercises,dailyExercises,applyDayPlan,pickDailyExercises,daySkipFixed,restoreDayFixed,clearDaySkipFixed,clearDayOverrides,dayKey} from '../dist/data.js';
import {parseLibraryRecommendation,parseDayRecommendation,reconcileDayDraft,readDayDraft,writeDayDraft,dayApplyPayload} from '../dist/ai-day.js';
import {messagesForDayPlan} from '../dist/ai-context.js';

const NOW=Date.now();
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
const json=value=>JSON.stringify(value);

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
 const {d,plan,a,b,press,fly}=fixture();
 applyDayPlan(d,plan,{ids:[press.id,fly.id],overrides:{[press.id]:{target:3}},skipFixed:[a.id,b.id]},NOW);
 assert.equal(restoreDayFixed(plan,a.id,NOW),true);
 assert.deepEqual(daySkipFixed(plan,NOW),[b.id]);
 assert.deepEqual(todayExercises(d,plan,NOW).map(item=>item.name),[a.name,press.name,fly.name]);
 assert.equal(restoreDayFixed(plan,'missing',NOW),false);
 pickDailyExercises(d,plan,[press.id],NOW);
 assert.deepEqual(daySkipFixed(plan,NOW),[b.id],'manual picks keep today\'s skipped fixed movements');
 assert.equal(clearDaySkipFixed(plan,NOW),true);
 assert.deepEqual(daySkipFixed(plan,NOW),[]);
 assert.deepEqual(todayExercises(d,plan,NOW).map(item=>item.name),[a.name,b.name,press.name]);
 assert.equal(clearDayOverrides(plan,NOW),true);
 assert.deepEqual(plan.daily,{date:dayKey(NOW),ids:[press.id]});
});

test('library parser keeps only candidate ids, caps count and clamps weights safely',()=>{
 const {plan,press,fly}=fixture();
 const evidence={[press.id]:{suggest:{sets:3,weight:32.5,baseWeight:30,step:2.5,basis:'最近 30kg×10；加 2.5kg'}}};
 const draft=parseLibraryRecommendation(json({summary:'今天练胸',exercises:[
  {id:press.id,sets:9,reps:[8,10,12],weight:50,why:'冲一把'},
  {id:'unknown',sets:3,reps:[1,2,3],weight:1},
  {id:fly.id,sets:3,reps:[12,15,20],weight:99,why:'没练过'}
 ]}),plan,{group:'胸',candidates:[press,fly],evidence,count:2,now:NOW});
 assert.equal(draft.mode,'library');
 assert.equal(draft.group,'胸');
 assert.deepEqual(draft.exercises.map(row=>row.id),[press.id,fly.id]);
 assert.equal(draft.ignored,1);
 assert.equal(draft.exercises[0].sets,6);
 assert.equal(draft.exercises[0].weight,32.5,'AI asked 50, local cap is one step above 30');
 assert.equal(draft.exercises[0].source,'library');
 assert.equal(draft.exercises[1].weight,10,'no history keeps the library default weight');
 assert.match(draft.exercises[1].why,/无历史/);
 assert.deepEqual(draft.skipFixed,plan.exercises.filter(item=>!item.optional).map(item=>item.id));
});

test('low readiness never increases a library weight',()=>{
 const {plan,press}=fixture();
 const science={readiness:{status:'low',reasons:['睡眠 5 小时'],signals:{}},evidence:{[press.id]:{suggest:{sets:3,weight:22.5,baseWeight:20,step:2.5,basis:'最近 20kg×10'}}},groups:{},notes:[]};
 const draft=parseLibraryRecommendation(json({exercises:[{id:press.id,sets:3,reps:[8,10,12],weight:25,why:'冲一把'}]}),plan,{group:'胸',candidates:[press],science,count:3,now:NOW});
 assert.equal(draft.exercises[0].weight,20);
});

test('plan mode sends today\'s picks to the AI and pre-includes them in the draft',()=>{
 const {d,plan,a,b,press,fly}=fixture();
 pickDailyExercises(d,plan,[press.id,fly.id],NOW);
 const selected=[a,b,press,fly];
 const messages=messagesForDayPlan({data:{exercises:selected.map(e=>({id:e.id,name:e.name}))}});
 assert.ok(JSON.stringify(messages).includes(press.name));
 const draft=parseDayRecommendation(json({summary:'含今日已选',exercises:[
  {id:a.id,trend:'stable',sets:[{index:1,type:'working',weight:a.weight,reps:8,rest:120}],why:'数据 [数据]',next:'下次加'},
  {id:press.id,trend:'progressing',sets:[{index:1,type:'working',weight:30,reps:10,rest:150},{index:2,type:'working',weight:30,reps:10,rest:150}],why:'30kg×10 [数据]',next:'加 2.5kg'}
 ]}),plan,{now:NOW,selected});
 assert.deepEqual(draft.exercises.map(row=>row.id),[a.id,b.id,press.id,fly.id]);
 assert.equal(draft.exercises.find(row=>row.id===press.id).setPlan.length,2);
 assert.match(draft.exercises.find(row=>row.id===press.id).why,/历史不足 \[数据\]/);
 assert.equal(draft.exercises.find(row=>row.id===fly.id).trend,'insufficient');
 assert.equal(draft.exercises.find(row=>row.id===a.id).setPlan.length,1);
 const apply=dayApplyPayload(draft);
 assert.deepEqual(apply.ids,[press.id,fly.id]);
 applyDayPlan(d,plan,apply,NOW);
 assert.deepEqual(dailyExercises(d,plan,NOW).map(item=>item.id),[press.id,fly.id]);
 assert.ok(plan.daily.overrides[a.id].setPlan);
 assert.equal(plan.daily.overrides[press.id].setPlan.length,2);
 assert.equal(plan.daily.overrides[a.id].rest,120);
 assert.equal(todayExercises(d,plan,NOW).find(item=>item.id===a.id).rest,120);
 validate(d);
});

test('JSON followed by prose is parsed and truncated JSON asks to retry',()=>{
 const {plan,a}=fixture();
 const reply=json({summary:'含说明',exercises:[{id:a.id,trend:'stable',sets:[{index:1,type:'working',weight:a.weight,reps:8,rest:120}],why:'数据 [数据]',next:'下次加'}]})+' 以上是今天的建议。';
 const draft=parseDayRecommendation(reply,plan,{now:NOW,selected:[a]});
 assert.equal(draft.summary,'含说明');
 assert.equal(draft.exercises[0].setPlan[0].rest,120);
 assert.throws(()=>parseDayRecommendation('{"exercises":[{"id":"x"}',plan,{now:NOW}),/不完整/);
});

test('pyramid and backoff sets survive, out-of-range weights clamp with guard notes',()=>{
 const {plan,a}=fixture();
 const detail={[a.id]:{recent:[{date:'2026-11-30',setCount:2,sets:[{type:'working',weight:100,reps:5},{type:'working',weight:80,reps:8}]}]}};
 const draft=parseDayRecommendation(json({exercises:[{id:a.id,trend:'progressing',why:'100kg×5 [数据]',next:'加 2.5kg',sets:[
  {index:1,type:'working',weight:100,reps:5,rest:180,note:'RIR2'},
  {index:2,type:'working',weight:80,reps:8,rest:150},
  {index:3,type:'working',weight:40,reps:10,rest:120},
  {index:4,type:'working',weight:200,reps:3,rest:180}
 ]}]}),plan,{now:NOW,selected:[a],detail});
 assert.deepEqual(draft.exercises[0].setPlan.map(set=>set.weight),[100,80,60,105]);
 assert.deepEqual(draft.exercises[0].guardNotes,['第3组已按安全范围调整','第4组已按安全范围调整']);
});

test('paired recent evidence blocks 75×10, corrects a false latest-set reason, and balances chest sets',()=>{
 const {plan}=fixture();
 const press=exercise('器械卧推',70,[8,10,12]),upper=exercise('器械上胸',30,[8,10,12]),cable=exercise('龙门架夹下胸',15,[12,15,20]);
 for(const e of [press,upper,cable])e.group='胸';
 plan.exercises=[press,upper,cable];
 const detail={
  [press.id]:{loadMode:'external',recent:[
   {date:'2026-12-02',sets:[
    {type:'working',weight:70,reps:10},{type:'working',weight:70,reps:10},
    {type:'working',weight:50,reps:10},{type:'working',weight:50,reps:10}
   ]},
   {date:'2026-11-24',sets:[
    {type:'working',weight:70,reps:8},{type:'working',weight:70,reps:8},
    {type:'working',weight:70,reps:7,rpe:10},{type:'working',weight:75,reps:5,rpe:10}
   ]}
  ]},
  [upper.id]:{loadMode:'external',recent:[
   {date:'2026-12-02',sets:[{type:'working',weight:70,reps:8},{type:'working',weight:70,reps:10}]},
   {date:'2026-11-16',sets:[{type:'working',weight:70,reps:12}]}
  ]}
 };
 const rec=(weight,reps)=>({type:'working',weight,reps,rest:180,note:'RIR2'});
 const draft=parseDayRecommendation(json({exercises:[
  {id:press.id,trend:'progressing',why:'最近一次75kg×5次，已达上限；上次10次，故加重至75kg',sets:[rec(75,10),rec(75,10),rec(75,10)]},
  {id:upper.id,trend:'stable',why:'最近一次70kg×12次，已到上限',sets:[rec(30,10),rec(30,10)]},
  {id:cable.id,trend:'stable',why:'15kg×15 [数据]',sets:[rec(15,15),rec(15,15),rec(15,15),rec(15,15),rec(15,15)]}
 ]}),plan,{now:NOW,selected:[press,upper,cable],detail});
 const rows=new Map(draft.exercises.map(row=>[row.id,row]));
 assert.deepEqual(rows.get(press.id).setPlan.map(set=>set.weight),[70,70,70],'the Epley cap prevents a 75×10 prescription');
 assert.match(rows.get(press.id).guardNotes.join(' '),/e1RM/);
 assert.match(rows.get(press.id).why,/2026-12-02.*70kg×10/,'the false “latest 75×5” claim is replaced with the actual latest set');
 assert.deepEqual(rows.get(press.id).evidence,[{ref:null,tag:'数据',claim:'负重已按本地逐组记录校验'}],'a mismatched AI explanation cannot keep an unrelated citation');
 assert.match(rows.get(upper.id).why,/2026-12-02.*70kg×8.*70kg×10/,'the earlier 70×12 result cannot be called the latest session');
 assert.doesNotMatch(rows.get(upper.id).why,/70kg×12/);
 assert.deepEqual([press,upper,cable].map(e=>rows.get(e.id).setPlan.length),[3,3,4]);
 assert.equal([press,upper,cable].reduce((sum,e)=>sum+rows.get(e.id).setPlan.length,0),10,'set redistribution preserves total chest volume');
 assert.match(rows.get(upper.id).guardNotes.join(' '),/组数.*均衡/);
 assert.match(rows.get(cable.id).guardNotes.join(' '),/组数.*均衡/);
});

test('a recorded RPE 10 load is not reused for the same or more reps as a routine work set',()=>{
 const {plan,press}=fixture();press.group='胸';
 plan.exercises=[press];
 const detail={[press.id]:{loadMode:'external',recent:[
  {date:'2026-12-02',sets:[{type:'working',weight:70,reps:10}]},
  {date:'2026-11-24',sets:[{type:'working',weight:75,reps:5,rpe:10}]}
 ]}};
 const draft=parseDayRecommendation(json({exercises:[{id:press.id,trend:'stable',why:'最近记录',sets:[{type:'working',weight:75,reps:5,rest:180,note:'RIR2'}]}]}),plan,{now:NOW,selected:[press],detail});
 assert.equal(draft.exercises[0].setPlan[0].weight,72.5);
 assert.match(draft.exercises[0].guardNotes.join(' '),/高强度/);
});

test('Epley guard does not reinterpret bodyweight plus extra-load records as external-load e1RM',()=>{
 const {plan,press}=fixture();press.group='背';
 plan.exercises=[press];
 const detail={[press.id]:{loadMode:'bodyweight',recent:[
  {date:'2026-12-02',loadMode:'bodyweight_plus_extra',sets:[{type:'working',weight:70,reps:10}]}
 ]}};
 const draft=parseDayRecommendation(json({exercises:[{id:press.id,trend:'stable',why:'按加重值保持',sets:[{type:'working',weight:75,reps:10,rest:180}]}]}),plan,{now:NOW,selected:[press],detail});
 assert.equal(draft.exercises[0].setPlan[0].weight,75);
 assert.equal(draft.exercises[0].guardNotes.length,0);
});

test('day prompt requires paired records and keeps RPE 10 distinct from a missed rep',()=>{
 const {plan,a}=fixture();
 const prompt=JSON.stringify(messagesForDayPlan({data:{exercises:[{id:a.id,name:a.name}]}}));
 assert.match(prompt,/latestTopSet/);
 assert.match(prompt,/bestE1rmSet/);
 assert.match(prompt,/不得把.*topWeight.*topReps.*拼接/);
 assert.match(prompt,/RPE≥9\.5/);
 assert.match(prompt,/高强度.*不等于.*失败/);
});

test('no-history actions are limited to defaultWeight ± one step',()=>{
 const {plan,a}=fixture();
 const draft=parseDayRecommendation(json({exercises:[{id:a.id,trend:'progressing',why:'无历史 [数据]',sets:[{index:1,type:'working',weight:80,reps:8,rest:120}]}]}),plan,{now:NOW,selected:[a],detail:{}});
 assert.equal(draft.exercises[0].trend,'insufficient');
 assert.match(draft.exercises[0].why,/历史不足 \[数据\]/);
 assert.equal(draft.exercises[0].setPlan[0].weight,a.weight+2.5);
});

test('evidence refs are validated and downgraded when the citation is unknown',()=>{
 const {plan,a}=fixture();
 const detail={[a.id]:{recent:[{date:'2026-11-30',setCount:1,sets:[{type:'working',weight:40,reps:8}]}]}};
 const draft=parseDayRecommendation(json({exercises:[{id:a.id,trend:'stable',why:'40kg×8 [数据]',sets:[{index:1,type:'working',weight:40,reps:8,rest:120}],evidence:[
  {ref:'ACSM2009',tag:'文献',claim:'负荷提高 2–10%'},
  {ref:'FAKE999',tag:'文献',claim:'伪造文献'},
  {ref:'ACSM2009',tag:'未知',claim:'未知标签'}
 ]}]}),plan,{now:NOW,selected:[a],detail});
 assert.equal(draft.exercises[0].evidence.length,3);
 assert.deepEqual(draft.exercises[0].evidence[0],{ref:'ACSM2009',tag:'文献',claim:'负荷提高 2–10%'});
 assert.deepEqual(draft.exercises[0].evidence[1],{ref:null,tag:'经验',claim:'伪造文献'});
 assert.deepEqual(draft.exercises[0].evidence[2],{ref:null,tag:'经验',claim:'未知标签'});
});

test('an old plan draft picks up today\'s selected library actions on reconcile',()=>{
 const {d,plan,a,b,press,fly}=fixture();
 const draft=parseDayRecommendation(json({exercises:[{id:a.id},{id:b.id}]}),plan,{now:NOW});
 pickDailyExercises(d,plan,[press.id,fly.id],NOW);
 const reconciled=reconcileDayDraft(draft,plan,{training:d,now:NOW});
 assert.deepEqual(reconciled.exercises.map(row=>row.id),[a.id,b.id,press.id,fly.id]);
 assert.equal(reconciled.exercises.at(-1).source,'library');
});

test('library draft applies with skipped fixed actions and survives reconcile',()=>{
 const {d,plan,a,b,press,fly}=fixture();
 const draft=parseLibraryRecommendation(json({exercises:[{id:press.id,sets:3,reps:[8,10,12],weight:30},{id:fly.id,sets:3,reps:[12,15,20],weight:10}]}),plan,{group:'胸',candidates:[press,fly],count:2,now:NOW});
 const storage=new Memory();
 writeDayDraft(storage,draft);
 assert.equal(readDayDraft(storage,plan,{training:d,now:NOW}).exercises.length,2);
 const payload=dayApplyPayload(readDayDraft(storage,plan,{training:d,now:NOW}));
 assert.deepEqual(payload.ids,[press.id,fly.id]);
 assert.deepEqual(payload.skipFixed,[a.id,b.id]);
 applyDayPlan(d,plan,payload,NOW);
 assert.deepEqual(todayExercises(d,plan,NOW).map(item=>item.name),[press.name,fly.name]);
 d.library=d.library.filter(item=>item.id!==fly.id);
 const reconciled=reconcileDayDraft(draft,plan,{training:d,now:NOW});
 assert.deepEqual(reconciled.exercises.map(row=>row.id),[press.id]);
 assert.deepEqual(reconciled.skipFixed,[a.id,b.id]);
 d.library=d.library.filter(item=>item.id!==press.id);
 assert.equal(reconcileDayDraft(draft,plan,{training:d,now:NOW}),null);
});
