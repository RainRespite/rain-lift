import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,dayKey,planFixedExercises} from '../dist/data.js';
import {buildLocalDayDraft,prescribeExercise} from '../dist/day-plan-engine.js';
import {AI_BASELINE_KEY,emptyBaseline,isExcluded,readBaseline,setBaselineExclusion,toggleBaselineExclusion,writeBaseline} from '../dist/ai-baseline.js';
import {exportFull,parseFull,restoreFull} from '../dist/backup.js';
import {SCIENCE_REFS} from '../dist/ai-context.js';

const NOW=Date.parse('2026-12-22T12:00:00+08:00');
const HOUR=3600000;
const DAY=86400000;
const at=(daysAgo,{hour=12}={})=>{
 const d=new Date(NOW-daysAgo*DAY);
 d.setHours(hour,0,0,0);
 return d.getTime();
};
const def=(id,name,reps,extra={})=>({id,name,unit:'kg',step:5,rest:120,reps,weight:20,target:3,group:'胸',...extra});
function trainingWith(planExercises,history=[],extra={}){
 return {format:'rainlift-web',version:1,plans:[{id:'plan-1',name:'胸',exercises:planExercises}],history,active:null,rest:null,library:[],...extra};
}
function session(id,daysAgo,exerciseDef,sets,{now=NOW,note=''}= {}){
 const started=at(daysAgo);
 const dayMs=now-DAY;
 const startedMs=Number.isFinite(dayMs)?started:started;
 return {
  id,planID:'plan-1',name:'胸',started:startedMs,ended:startedMs+HOUR,note,
  movements:[{id:`move-${id}`,exercise:structuredClone(exerciseDef),skipped:false,sets:sets.map((item,index)=>({
   id:`${id}-s${index}`,weight:item.weight,reps:item.reps,date:startedMs+index*1000,
   load:{schemaVersion:1,mode:item.mode??'external',unit:'kg'},
   performance:{schemaVersion:1,setType:item.type??'normal',toFailure:item.failure===true,effort:item.rpe!=null?{kind:'exact',rpe:item.rpe}:null}
  }))}]
 };
}
const sets=(weight,reps,count,extra={})=>Array.from({length:count},()=>({weight,reps,...extra}));
const rowShape=result=>result.row.setPlan.map(set=>`${set.weight}x${set.reps}`);

test('acceptance-shaped history: bench and upper chest prescriptions are deterministic and match the local rules',()=>{
 const bench=def('bench','器械卧推',[6,8,10],{rest:300,target:4});
 const upper=def('upper','器械上胸',[8,10,12],{rest:180,target:4});
 const history=[
  session('bench-1116',36,bench,[{weight:70,reps:7,rpe:10},{weight:70,reps:6},{weight:60,reps:8}]),
  session('bench-1108',44,bench,[{weight:70,reps:6},{weight:70,reps:6},{weight:65,reps:7},{weight:65,reps:8}]),
  session('bench-1124',28,bench,[{weight:70,reps:8},{weight:70,reps:8},{weight:70,reps:7,rpe:10},{weight:75,reps:5,rpe:10}]),
  session('bench-1130',22,bench,[{weight:70,reps:10},{weight:70,reps:10},{weight:50,reps:10},{weight:50,reps:10}]),
  session('bench-1216',6,bench,[{weight:65,reps:10,rpe:9},{weight:65,reps:10,rpe:9},{weight:65,reps:10,rpe:9.5},{weight:60,reps:10,rpe:10,failure:true}]),
  session('upper-1108',44,upper,[{weight:75,reps:10,rpe:10},{weight:75,reps:7},{weight:65,reps:8},{weight:60,reps:8},{weight:60,reps:8}]),
  session('upper-1116',36,upper,[{weight:70,reps:10,rpe:8},{weight:70,reps:10,rpe:9},{weight:70,reps:12}]),
  session('upper-1124',28,upper,[{weight:80,reps:8,rpe:9},{weight:80,reps:10,rpe:10},{weight:80,reps:8}]),
  session('upper-1130',22,upper,[{weight:70,reps:8},{weight:70,reps:10}])
 ];
 const training=trainingWith([bench,upper],history);
 const benchResult=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.deepEqual(rowShape(benchResult),['70x7','70x7','70x7','65x8']);
 assert.equal(benchResult.row.rest,300);
 assert.equal(benchResult.meta.targetReserve,1);
 assert.equal(benchResult.meta.capability,88.8);
 assert.ok(benchResult.row.why.length<=25);
 assert.ok(benchResult.row.next.length<=25);
 assert.equal(benchResult.row.setPlan.every(set=>set.note==='剩 1 次就停'),true);
 assert.equal(benchResult.row.evidence.length,1);
 assert.equal(benchResult.row.evidence[0].ref,'ACSM2009');

 const upperResult=prescribeExercise(training,upper,{now:NOW,readinessStatus:'unknown'});
 assert.deepEqual(rowShape(upperResult),['70x10','70x10','70x10']);
 assert.equal(upperResult.row.rest,180);
 assert.equal(upperResult.meta.targetReserve,2);
 assert.equal(upperResult.meta.capability,98);
 assert.equal(upperResult.row.why,'停练22天，回归70kg×10');
 assert.equal(upperResult.row.evidence.length,0);

 const draft=buildLocalDayDraft(training,training.plans[0],{mode:'plan',selected:[bench,upper],now:NOW,readinessStatus:'unknown'});
 assert.equal(draft.version,2);
 assert.equal(draft.source,'local');
 assert.equal(draft.exercises.length,2);
 assert.equal(draft.exercises[0].fixed,true);
 assert.equal(draft.exercises[0].setPlan.length,4);
 assert.equal(draft.exercises[1].setPlan.length,3);
 assert.deepEqual(draft.exclusions,[]);
 assert.deepEqual(buildLocalDayDraft(training,training.plans[0],{mode:'plan',selected:[bench,upper],now:NOW,readinessStatus:'unknown'}),draft,'same input must give the same draft');

 // 12-16 replay: before that day's session, using the same history minus the 12-16 record
 const replayTraining=trainingWith([bench,upper],history.filter(item=>item.id!=='bench-1216'));
 const replay=prescribeExercise(replayTraining,bench,{now:at(6),readinessStatus:'unknown'});
 assert.deepEqual(rowShape(replay),['70x6','70x6','70x6','65x7']);
 assert.equal(replay.meta.targetReserve,2);
 assert.equal(replay.row.setPlan.some(set=>set.weight>=75),false);

 // marking 11-30 upper chest as slow/different equipment moves the baseline
 const service=trainingWith([bench,upper],history);
 const baseline={format:'rainlift-ai-baseline',version:1,excluded:{[upper.id]:{'upper-1130':true}}};
 const marked=prescribeExercise(service,upper,{now:NOW,baseline,readinessStatus:'unknown'});
 assert.deepEqual(rowShape(marked),['75x8','75x8','75x8']);
 assert.equal(marked.meta.targetReserve,2);
 assert.equal(marked.meta.lastCapDate,dayKey(at(28)));
 const markedDraft=buildLocalDayDraft(service,service.plans[0],{mode:'plan',selected:[bench,upper],now:NOW,baseline,readinessStatus:'unknown'});
 assert.equal(markedDraft.exclusions.length,1);
 assert.match(markedDraft.exclusions[0].date,/^\d{4}-\d{2}-\d{2}$/);
 assert.match(markedDraft.exclusions[0].sets,/70kg×8、70kg×10/);
 assert.equal(markedDraft.exclusions[0].sessionId,'upper-1130');
});

test('one outlier session does not drive the capability median or trigger a weight increase',()=>{
 const bench=def('bench','器械卧推',[6,8,10],{rest:300,target:3});
 const history=[
  session('s1',22,bench,sets(55,8,3)),
  session('s2',16,bench,sets(55,8,3)),
  session('s3',10,bench,sets(70,10,3)),
  session('s4',2,bench,sets(55,10,3))
 ];
 const training=trainingWith([bench],history);
 const result=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(result.meta.capability,73.3);
 assert.equal(result.meta.addCheck.ok,false);
 assert.equal(result.row.setPlan[0].weight,55);
 assert.equal(result.meta.weightAction,'沿用主重量');
});

test('all main sets at the rep ceiling without failure add one step even when RPE was not recorded',()=>{
 const bench=def('bench','器械卧推',[6,8,10],{step:2.5,rest:300,target:3});
 const history=[
  session('s1',9,bench,sets(50,10,3)),
  session('s2',5,bench,sets(50,10,3)),
  session('s3',2,bench,sets(50,10,3))
 ];
 const training=trainingWith([bench],history);
 const result=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(result.meta.weightAction.startsWith('加一档'),true);
 assert.equal(result.row.setPlan[0].weight,52.5);
 assert.equal(result.meta.targetReps+result.meta.targetReserve<=result.meta.maxRepsAtWeight+1e-9,true);
 assert.equal(result.row.setPlan.length<=4,true);
 assert.ok(result.row.evidence.some(item=>item.ref==='ACSM2009'));
});

test('a session with failure or RPE 10 on main sets blocks the step increase',()=>{
 const bench=def('bench','器械卧推',[6,8,10],{step:2.5,rest:300,target:3});
 const history=[
  session('s1',9,bench,sets(50,10,3)),
  session('s2',5,bench,sets(50,10,3)),
  session('s3',2,bench,[{weight:50,reps:10},{weight:50,reps:10},{weight:50,reps:10,rpe:10}])
 ];
 const training=trainingWith([bench],history);
 const result=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(result.row.setPlan[0].weight,50);
 assert.equal(result.meta.weightAction,'沿用主重量');
 assert.ok(result.row.evidence.some(item=>item.ref==='REF2023'));
});

test('regression sessions raise reserve, reduce to a weight supported by the ceiling and reduce sets when the muscle was idle 21+ days',()=>{
 const bench=def('bench','器械卧推',[8,12],{step:5,rest:300,target:3});
 const history=[
  session('s1',40,bench,sets(60,10,3)),
  session('s2',30,bench,sets(60,10,3)),
  session('s3',22,bench,sets(60,10,3))
 ];
 const training=trainingWith([bench],history);
 const result=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(result.meta.regression,true);
 assert.equal(result.meta.gapExercise,22);
 assert.equal(result.meta.gapMuscle,22);
 assert.equal(result.meta.targetReserve,2);
 assert.equal(result.row.setPlan[0].weight,55);
 assert.equal(result.meta.targetReps,11);
 assert.ok(result.row.setPlan.length<=3);
 assert.equal(result.meta.dropByMuscle,true);
});

test('a drop step is taken when more than half of the main sets are below the lower rep bound',()=>{
 const bench=def('bench','器械卧推',[8,12],{step:5,rest:300,target:3});
 const history=[
  session('s1',12,bench,sets(60,10,3)),
  session('s2',9,bench,sets(60,10,3)),
  session('s3',2,bench,[{weight:60,reps:5},{weight:60,reps:5},{weight:60,reps:9}])
 ];
 const training=trainingWith([bench],history);
 const result=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(result.meta.dropByReps,true);
 assert.equal(result.row.setPlan[0].weight,55);
});

test('weekly volume below the evidence floor adds one set with a backoff fourth set; readiness low removes a set and blocks increases',()=>{
 const bench=def('bench','器械卧推',[6,12],{step:5,rest:300,target:3});
 const history=[
  session('s1',10,bench,sets(50,10,3)),
  session('s2',6,bench,sets(50,10,3)),
  session('s3',2,bench,sets(50,10,3))
 ];
 const training=trainingWith([bench],history);
 const normal=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(normal.row.setPlan.length,4);
 assert.equal(normal.row.setPlan.at(-1).weight,45);
 assert.equal(normal.row.setPlan.at(-1).reps,normal.meta.targetReps+1);
 assert.equal(normal.meta.plusEligible,true);
 assert.ok(normal.row.evidence.some(item=>item.ref==='ACSM2026'));
 const low=prescribeExercise(training,bench,{now:NOW,readinessStatus:'low'});
 assert.equal(low.meta.targetReserve,2);
 assert.equal(low.row.setPlan.length<=3,true);
 assert.ok(low.row.setPlan[0].weight<=normal.row.setPlan[0].weight);
});

test('high-rep, bodyweight and desc-style exercises follow the last structure without the e1RM formula',()=>{
 const hang=def('hang','悬垂举腿',[15,20],{step:2.5,rest:90,target:3,group:'核心'});
 const hangHistory=[
  session('h1',7,hang,sets(7.5,20,3)),
  session('h2',4,hang,sets(7.5,20,3)),
  session('h3',2,hang,sets(7.5,20,3))
 ];
 const hangTraining=trainingWith([hang],hangHistory);
 const hangResult=prescribeExercise(hangTraining,hang,{now:NOW,readinessStatus:'unknown'});
 assert.equal(hangResult.meta.mode,'special');
 assert.deepEqual(rowShape(hangResult),['10x20','10x20','10x20']);
 assert.equal(hangResult.row.rest,90);

 const curl=def('curl','龙门架弯举递减',[25,30,35],{step:4,rest:180,target:4,group:'手臂'});
 const curlHistory=[session('c1',2,curl,[{weight:45,reps:25},{weight:45,reps:25},{weight:35,reps:35},{weight:35,reps:35}])];
 const curlResult=prescribeExercise(trainingWith([curl],curlHistory),curl,{now:NOW,readinessStatus:'unknown'});
 assert.equal(curlResult.meta.mode,'special');
 assert.deepEqual(rowShape(curlResult),['45x25','45x25','35x35','35x35']);

 const assist=def('assist','辅助引体',[6,10],{step:2.5,rest:120,target:3,group:'背'});
 const assistHistory=[session('a1',2,assist,sets(30,10,3,{mode:'assisted'}))];
 const assistResult=prescribeExercise(trainingWith([assist],assistHistory),assist,{now:NOW,readinessStatus:'unknown'});
 assert.equal(assistResult.meta.mode,'special');
 assert.equal(assistResult.meta.capability,null);
});

test('no-history and single-sample exercises fall back conservatively without increasing weight',()=>{
 const bench=def('bench','器械卧推',[8,10,12],{step:5,rest:300,target:5,weight:40});
 const empty=trainingWith([bench],[]);
 const noHistory=prescribeExercise(empty,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(noHistory.meta.mode,'no-history');
 assert.equal(noHistory.row.setPlan[0].weight,40);
 assert.equal(noHistory.row.setPlan.length,3);
 assert.equal(noHistory.row.setPlan[0].reps,10);
 assert.equal(noHistory.row.evidence.length,0);
 assert.match(noHistory.row.why,/历史不足/);

 const single=trainingWith([bench],[session('s1',2,bench,sets(40,8,3))]);
 const copy=prescribeExercise(single,bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(copy.meta.mode,'standard');
 assert.equal(copy.meta.capability,null);
 assert.deepEqual(rowShape(copy),['40x8','40x8','40x8']);
 assert.match(copy.meta.weightAction,/照上次做/);
});

test('baseline exclusions can be toggled, read back, and survive full backup round-trips including legacy backups',()=>{
 class Memory{
  values=new Map();
  getItem(key){return this.values.get(key)??null;}
  setItem(key,value){this.values.set(key,String(value));}
  removeItem(key){this.values.delete(key);}
 }
 const storage=new Memory();
 assert.deepEqual(readBaseline(storage),emptyBaseline());
 assert.equal(isExcluded(readBaseline(storage),'ex','s'),false);
 const set=setBaselineExclusion(emptyBaseline(),'ex','s',true);
 writeBaseline(storage,set);
 assert.equal(isExcluded(readBaseline(storage),'ex','s'),true);
 const raw=JSON.parse(storage.getItem(AI_BASELINE_KEY));
 assert.equal(raw.format,'rainlift-ai-baseline');
 assert.equal(raw.version,1);
 const off=toggleBaselineExclusion(storage,'ex','s');
 assert.equal(off.excluded,false);
 assert.equal(isExcluded(off.baseline,'ex','s'),false);
 storage.setItem(AI_BASELINE_KEY,'{"format":"bad"}');
 assert.deepEqual(readBaseline(storage),emptyBaseline());

 const training=initial();
 writeBaseline(storage,setBaselineExclusion(emptyBaseline(),'ex','s',true));
 const backup=exportFull(storage,training,NOW);
 assert.equal(typeof backup.parts[AI_BASELINE_KEY],'string');
 const target=new Memory();
 restoreFull(target,parseFull(JSON.stringify(backup)));
 assert.equal(isExcluded(readBaseline(target),'ex','s'),true);

 const legacy=structuredClone(backup);
 delete legacy.parts[AI_BASELINE_KEY];
 const accepted=parseFull(JSON.stringify(legacy));
 assert.equal(Object.hasOwn(accepted.parts,AI_BASELINE_KEY),false);
 const legacyTarget=new Memory();
 legacyTarget.setItem(AI_BASELINE_KEY,storage.getItem(AI_BASELINE_KEY));
 restoreFull(legacyTarget,accepted);
 assert.equal(legacyTarget.getItem(AI_BASELINE_KEY),null);
});

test('a rejected or malformed baseline never blocks reading training and all prescriptions keep their invariants',()=>{
 const bench=def('bench','器械卧推',[6,8,10],{rest:300,target:3});
 const upper=def('upper','器械上胸',[8,10,12],{rest:180,target:4});
 const training=initial();
 training.plans[0].exercises=[bench,upper];
 const history=[
  session('bench-1',30,bench,sets(60,8,3)),
  session('bench-2',20,bench,sets(60,8,3)),
  session('bench-3',2,bench,sets(60,10,3))
 ];
 training.history=history;
 const draft=buildLocalDayDraft(training,training.plans[0],{mode:'plan',selected:planFixedExercises(training.plans[0]),now:NOW,readinessStatus:'unknown'});
 for(const row of draft.exercises){
  assert.ok(row.why.length<=25);
  assert.ok(row.next.length<=25);
  assert.ok(row.evidence.length<=1);
  for(const item of row.evidence)if(item.tag==='文献')assert.ok(Object.hasOwn(SCIENCE_REFS,item.ref));
  assert.ok(row.setPlan.length<=8);
  assert.ok(row.setPlan.every(set=>set.rest>=15&&set.rest<=3600));
 }
 const first=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 const second=prescribeExercise(training,bench,{now:NOW,readinessStatus:'unknown'});
 assert.deepEqual(first,second);
 assert.ok(first.row.setPlan[0].weight<=first.meta.mainWeight+first.meta.step+1e-9);
 assert.ok(first.row.setPlan.length<=4);
 if(first.meta.weightAction.startsWith('加一档'))assert.ok(first.meta.targetReps+first.meta.targetReserve<=first.meta.maxRepsAtWeight+1e-9);
});

test('an excluded session leaves the capability ledger but still counts as training for gap and muscle days',()=>{
 const bench=def('bench','器械卧推',[6,10],{step:5,rest:300,target:3});
 const history=[
  session('old1',40,bench,sets(50,10,3)),
  session('old2',32,bench,sets(50,10,3)),
  session('old3',24,bench,sets(50,10,3)),
  session('recent',5,bench,sets(80,5,3))
 ];
 const baseline={format:'rainlift-ai-baseline',version:1,excluded:{[bench.id]:{recent:true}}};
 const result=prescribeExercise(trainingWith([bench],history),bench,{now:NOW,baseline,readinessStatus:'unknown'});
 assert.equal(result.meta.gapExercise,5);
 assert.equal(result.meta.gapMuscle,5);
 assert.equal(result.meta.regression,false);
 assert.equal(result.meta.lastCapDate,dayKey(at(24)));
 assert.equal(result.meta.capability,66.7);
});

test('the weekly extra set is granted to at most one exercise per muscle group',()=>{
 const a=def('a','器械卧推',[6,12],{step:5,rest:300,target:3});
 const b=def('b','器械上胸',[6,12],{step:5,rest:180,target:3});
 const history=[
  session('a1',20,a,sets(50,10,3)),
  session('a2',16,a,sets(50,10,3)),
  session('a3',12,a,sets(50,10,3)),
  session('b1',18,b,sets(50,10,3)),
  session('b2',14,b,sets(50,10,3)),
  session('b3',10,b,sets(50,10,3))
 ];
 const training=trainingWith([a,b],history);
 const draft=buildLocalDayDraft(training,training.plans[0],{mode:'plan',selected:[a,b],now:NOW,readinessStatus:'unknown'});
 const rowA=draft.exercises.find(row=>row.id==='a'),rowB=draft.exercises.find(row=>row.id==='b');
 assert.equal(rowA.sets,4);
 assert.equal(rowB.sets,3);
});

test('the backoff fourth set adds one rep but never exceeds the rep ceiling',()=>{
 const bench=def('bench','器械卧推',[6,10],{step:5,rest:300,target:3});
 const history=[
  session('s1',8,bench,sets(60,10,3,{rpe:8})),
  session('s2',5,bench,sets(60,10,3,{rpe:8})),
  session('s3',2,bench,sets(60,8,3))
 ];
 const result=prescribeExercise(trainingWith([bench],history),bench,{now:NOW,readinessStatus:'unknown'});
 assert.equal(result.row.setPlan.length,4);
 assert.equal(result.meta.targetReps,10);
 assert.equal(result.row.setPlan.at(-1).weight,55);
 assert.equal(result.row.setPlan.at(-1).reps,10);
});

test('low readiness blocks a step increase even when all main sets hit the rep ceiling',()=>{
 const bench=def('bench','器械卧推',[6,8,10],{step:2.5,rest:300,target:3});
 const history=[
  session('s1',9,bench,sets(50,10,3)),
  session('s2',5,bench,sets(50,10,3)),
  session('s3',2,bench,sets(50,10,3))
 ];
 const result=prescribeExercise(trainingWith([bench],history),bench,{now:NOW,readinessStatus:'low'});
 assert.equal(result.row.setPlan[0].weight,50);
 assert.equal(result.meta.targetReserve,2);
 assert.equal(result.meta.weightAction,'沿用主重量');
 assert.equal(result.row.evidence.some(item=>item.ref==='REF2023'),true);
});
