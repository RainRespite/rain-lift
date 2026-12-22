import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,start,record,finish,pickDailyExercises,dayKey,KEY as TRAINING_KEY} from '../dist/data.js';
import {AI_CHAT_KEY,AI_SETTINGS_KEY,readAIChat,readAISettings,writeAISettings} from '../dist/ai-client.js';
import {AI_DAY_KEY} from '../dist/ai-day.js';
import {AI_BASELINE_KEY,readBaseline} from '../dist/ai-baseline.js';
import {Storage,createAppHarness} from './helpers/app-harness.mjs';

const KEY='sk-local-test-123456';
const sse='data: {"choices":[{"delta":{"content":"分析完成"}}]}\n\ndata: [DONE]\n\n';
const DAY=864e5;
function fixture(){
 const training=initial();
 training.plans[0].exercises=[exercise('卧推',40)];
 start(training,training.plans[0].id);
 record(training,training.active.movements[0].id,8,40);
 finish(training);
 training.history[0].note='私人备注不要发送';
 return training;
}
function dayFixture(){
 const training=initial(),plan=training.plans[0];
 plan.name='胸';
 const bench={...exercise('器械卧推',40,[6,8,10],300),group:'胸',step:5,target:4};
 const fly={...exercise('哑铃飞鸟',12,[12,15,20],120),group:'胸',step:2.5,optional:true};
 plan.exercises=[bench,fly];
 pickDailyExercises(training,plan,[fly.id]);
 return {training,plan,bench,fly};
}
function historyFixture(){
 const training=initial(),plan=training.plans[0];
 plan.name='胸';
 const bench={...exercise('器械卧推',40,[6,8,10],300),group:'胸',step:5,target:4};
 plan.exercises=[bench];
 const add=(daysAgo)=>{
  start(training,plan.id);
  const movement=training.active.movements[0];
  for(const reps of [10,10,10])record(training,movement.id,reps,50,false);
  finish(training);
  const session=training.history[0],started=Date.now()-daysAgo*DAY;
  session.started=started;session.ended=started+3600000;
  session.movements[0].exercise=structuredClone(bench);
  session.movements[0].sets.forEach((set,index)=>{set.date=started+index*1000;});
  return session;
 };
 const older=add(30),recent=add(6);
 return {training,plan,bench,older,recent};
}
const configured=(storage,{consent=true}={})=>writeAISettings(storage,{apiKey:KEY,model:'qwen-flash',consentAt:consent?new Date().toISOString():null,dayConsentAt:consent?new Date().toISOString():null});
const settle=async()=>{for(let i=0;i<50;i++)await new Promise(resolve=>setImmediate(resolve));};

test('the AI tab explains setup, never auto-sends and hides the full key after saving',()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return new Response(sse,{status:200});};
 try{
  const storage=new Storage(),app=createAppHarness(fixture(),{storage});
  app.action('nav',{view:'ai'});
  assert.match(app.html,/连接百炼/);
  assert.match(app.html,/填写 API Key/);
  assert.match(app.html,/打开百炼 API Key 页面/);
  assert.match(app.html,/今日推荐已改为本地规则生成/);
  assert.match(app.html,/data-action="ai-save"/);
  assert.doesNotMatch(app.html,/data-action="ai-analyze"/);
  assert.equal(calls,0);
  app.run("document.querySelector('#ai-key').value='sk-local-test-123456'");
  app.action('ai-save');
  const saved=readAISettings(storage);
  assert.equal(saved.apiKey,KEY);
  assert.equal(saved.model,'qwen-flash');
  assert.equal(saved.consentAt,null);
  assert.equal(app.html.includes(KEY),false);
  assert.match(app.html,/sk-…3456/);
  assert.match(app.html,/data-action="ai-analyze"/);
  assert.equal(calls,0);
 }finally{globalThis.fetch=original;}
});

test('the first analysis asks for explicit consent with a preview and sends nothing before it',async()=>{
 const original=globalThis.fetch;const calls=[];globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(sse,{status:200});};
 try{
  const storage=new Storage();configured(storage,{consent:false});
  const app=createAppHarness(fixture(),{storage});
  app.action('nav',{view:'ai'});
  app.action('ai-analyze');
  assert.match(app.modalHtml,/启用 AI 分析/);
  assert.match(app.modalHtml,/训练简报/);
  assert.match(app.modalHtml,/卧推/);
  assert.equal(calls.length,0);
  app.modalAction('cancel');
  assert.equal(app.modalOpen,false);
  assert.equal(calls.length,0);
  assert.equal(storage.getItem(AI_CHAT_KEY),null);
  app.action('ai-analyze');
  app.submit({consent:'on'});
  await settle();
  assert.equal(calls.length,1);
  assert.ok(readAISettings(storage).consentAt);
  const chat=readAIChat(storage);
  assert.equal(chat.at(-1).role,'assistant');
  assert.equal(chat.at(-1).content,'分析完成');
  assert.match(app.html,/分析完成/);
  const body=JSON.stringify(JSON.parse(calls[0].options.body));
  assert.match(body,/<report>/);
  assert.equal(body.includes('私人备注不要发送'),false);
  assert.equal(body.includes(KEY),false);
  assert.equal(JSON.parse(calls[0].options.body).enable_thinking,false);
  assert.equal(calls[0].options.headers.authorization,'Bearer '+KEY);
 }finally{globalThis.fetch=original;}
});

test('offline AI is disabled while local records stay available',()=>{
 const storage=new Storage();configured(storage);
 const app=createAppHarness(fixture(),{storage,globals:{navigator:{onLine:false}}});
 app.action('nav',{view:'ai'});
 assert.match(app.html,/AI 需要联网/);
 assert.match(app.html,/data-action="ai-analyze" disabled/);
 assert.match(app.html,/data-action="ai-send" disabled/);
});

test('clearing the local key also removes the local conversation',()=>{
 const storage=new Storage();configured(storage);
 storage.setItem(AI_CHAT_KEY,JSON.stringify([{role:'user',content:'旧问题',at:1}]));
 const app=createAppHarness(fixture(),{storage});
 app.action('nav',{view:'ai'});
 assert.match(app.html,/旧问题/);
 app.action('ai-forget');
 assert.match(app.modalHtml,/清除本机 AI 设置/);
 app.modalAction('confirm');
 assert.equal(storage.getItem(AI_SETTINGS_KEY),null);
 assert.equal(storage.getItem(AI_CHAT_KEY),null);
 assert.match(app.html,/填写 API Key/);
 assert.doesNotMatch(app.html,/旧问题/);
});

test('each new question replaces the previous exchange and the answer can be deleted',async()=>{
 const original=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,options)=>{calls.push(JSON.parse(options.body));return new Response(sse,{status:200});};
 try{
  const storage=new Storage();configured(storage);
  const app=createAppHarness(fixture(),{storage});
  app.action('nav',{view:'ai'});
  app.run("document.querySelector('#ai-question').value='第一个问题'");
  app.action('ai-send');
  await settle();
  assert.equal(JSON.parse(storage.getItem(AI_CHAT_KEY)).length,2);
  app.run("document.querySelector('#ai-question').value='第二个问题'");
  app.action('ai-send');
  await settle();
  const chat=JSON.parse(storage.getItem(AI_CHAT_KEY));
  assert.equal(chat.length,2);
  assert.equal(chat[0].content,'第二个问题');
  assert.equal(JSON.stringify(calls[1]).includes('第一个问题'),false);
  assert.match(app.html,/删除这一问一答/);
  app.action('ai-msg-delete',{index:'0'});
  assert.equal(storage.getItem(AI_CHAT_KEY),'[]');
  assert.doesNotMatch(app.html,/第二个问题/);
 }finally{globalThis.fetch=original;}
});

test('the AI tab can open a chosen plan day page for today recommendations',()=>{
 const training=initial(),storage=new Storage();configured(storage);
 const app=createAppHarness(training,{storage});
 app.action('nav',{view:'ai'});
 assert.match(app.html,/去今日训练生成推荐/);
 app.action('ai-day-open');
 assert.match(app.modalHtml,/选择计划/);
 app.modalAction('plan-1');
 assert.equal(app.modalOpen,false);
 assert.match(app.html,/今日推荐/);
 assert.match(app.html,/生成今日推荐/);
});

test('training page shows the per-set recommendation for the current action',()=>{
 const training=initial(),plan=training.plans[0],exerciseRow=plan.exercises[0];
 plan.daily={date:dayKey(Date.now()),ids:[],overrides:{[exerciseRow.id]:{target:2,reps:[8,9,10],weight:50,rest:150,setPlan:[
  {index:1,type:'working',weight:50,reps:8,rest:150,note:'RIR2'},
  {index:2,type:'working',weight:50,reps:8,rest:150}
 ]}}};
 start(training,plan.id);
 const app=createAppHarness(training,{storage:new Storage()});
 assert.match(app.html,/今日推荐/);
 assert.match(app.html,/组1 50 kg×8 · 休息150s · RIR2/);
 assert.match(app.html,/组2 50 kg×8 · 休息150s/);
});

test('local day recommendations generate offline without an API key, call no model and include sets, reason and progression',()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return new Response(sse,{status:200});};
 try{
  const {training,plan,bench}=dayFixture(),storage=new Storage();
  const app=createAppHarness(training,{storage,globals:{navigator:{onLine:false}}});
  app.action('day-open',{id:plan.id});
  assert.match(app.html,/今日推荐/);
  assert.match(app.html,/生成今日推荐/);
  assert.match(app.html,/不需要联网或 API Key/);
  app.action('ai-day-generate',{plan:plan.id,mode:'plan'});
  assert.equal(calls,0);
  assert.equal(app.modalOpen,false);
  const draft=JSON.parse(storage.getItem(AI_DAY_KEY));
  assert.equal(draft.version,2);
  assert.equal(draft.source,'local');
  assert.equal(draft.planID,plan.id);
  assert.deepEqual(draft.exercises.map(row=>row.id),[bench.id,plan.exercises[1].id]);
  assert.equal(draft.exercises[0].setPlan.length,3);
  assert.equal(draft.exercises[0].setPlan[0].weight,40);
  assert.equal(draft.exercises[0].setPlan[0].rest,300);
  assert.equal(draft.exercises[0].setPlan[0].note,'剩 1 次就停');
  assert.ok(draft.exercises[0].why.length<=25);
  assert.ok(draft.exercises[0].next.length<=25);
  assert.match(app.html,/剩 1 次就停/);
  assert.match(app.html,/休息 300s/);
  assert.match(app.html,/数字由本地规则生成，不联网、不调用模型/);
  const first=structuredClone(draft.exercises);
  app.action('ai-day-regenerate',{plan:plan.id,mode:'plan'});
  assert.deepEqual(JSON.parse(storage.getItem(AI_DAY_KEY)).exercises,first,'same input must produce the same prescription');
  assert.equal(calls,0);
 }finally{globalThis.fetch=original;}
});

test('local day recommendations can be edited, toggled, applied and cleared locally',()=>{
 const {training,plan,bench,fly}=dayFixture(),storage=new Storage();
 const app=createAppHarness(training,{storage});
 app.action('day-open',{id:plan.id});
 app.action('ai-day-generate',{plan:plan.id,mode:'plan'});
 app.action('ai-day-apply',{plan:plan.id});
 const saved=JSON.parse(storage.getItem(TRAINING_KEY));
 assert.equal(saved.plans[0].daily.overrides[bench.id].setPlan.length,3);
 assert.equal(saved.plans[0].daily.ids.includes(fly.id),true);
 assert.match(app.html,/休息 300 秒/);
 app.action('ai-day-toggle',{plan:plan.id,id:fly.id});
 app.action('ai-day-apply',{plan:plan.id});
 assert.deepEqual(JSON.parse(storage.getItem(TRAINING_KEY)).plans[0].daily.ids,[]);
 app.action('ai-day-edit',{plan:plan.id,id:bench.id});
 assert.match(app.modalHtml,/调整逐组推荐/);
 app.field('w0','50');app.field('r0','8');app.field('s0','120');
 app.submit();
 assert.equal(JSON.parse(storage.getItem(AI_DAY_KEY)).exercises[0].setPlan[0].weight,50);
 app.action('ai-day-clear');
 assert.equal(storage.getItem(AI_DAY_KEY),null);
});

test('legacy v1 model drafts are discarded and regenerated locally with a notice',()=>{
 const {training,plan,bench}=dayFixture(),storage=new Storage();
 storage.setItem(AI_DAY_KEY,JSON.stringify({format:'rainlift-ai-day',version:1,planID:plan.id,date:dayKey(Date.now()),summary:'旧AI摘要',planWhy:'旧模型',exercises:[{id:bench.id,sets:5,weight:99,setPlan:[{index:1,type:'working',weight:99,reps:1,rest:60}],why:'旧模型理由'}]}));
 const app=createAppHarness(training,{storage});
 app.action('day-open',{id:plan.id});
 const draft=JSON.parse(storage.getItem(AI_DAY_KEY));
 assert.equal(draft.version,2);
 assert.equal(draft.source,'local');
 assert.match(app.html,/旧版草稿已失效，已重新生成/);
 assert.doesNotMatch(app.html,/旧AI摘要/);
 assert.equal(draft.exercises[0].setPlan[0].weight,40);
});

test('records page baseline toggle excludes a session and the day draft shows and can undo it',()=>{
 const {training,plan,bench,recent}=historyFixture(),storage=new Storage();
 const app=createAppHarness(training,{storage});
 app.action('history-open',{id:bench.id});
 assert.match(app.html,/今日推荐基线/);
 assert.match(app.html,/换了器械\/放慢节奏/);
 app.action('ai-baseline-toggle',{exercise:bench.id,session:recent.id});
 assert.equal(readBaseline(storage).excluded[bench.id][recent.id],true);
 assert.match(app.html,/已排除：换了器械\/放慢/);
 app.action('day-open',{id:plan.id});
 app.action('ai-day-generate',{plan:plan.id,mode:'plan'});
 let draft=JSON.parse(storage.getItem(AI_DAY_KEY));
 assert.equal(draft.exclusions.length,1);
 assert.equal(draft.exclusions[0].sessionId,recent.id);
 assert.match(app.html,/已排除出能力估算/);
 assert.match(app.html,/撤销/);
 app.action('ai-baseline-toggle',{exercise:bench.id,session:recent.id,plan:plan.id});
 assert.equal(Object.keys(readBaseline(storage).excluded).length,0);
 draft=JSON.parse(storage.getItem(AI_DAY_KEY));
 assert.equal(draft.exclusions.length,0);
 assert.doesNotMatch(app.html,/已排除出能力估算/);
});

test('post-set effort prompt maps 0/1/2/3+ to RPE 10/9/8/7 and can be skipped',()=>{
 const build=()=>{
  const training=initial(),plan=training.plans[0];
  plan.exercises[0].target=3;
  start(training,plan.id);
  const movement=training.active.movements[0];
  for(let index=0;index<3;index++)movement.sets.push({id:'quick-set-'+index,weight:40,reps:10,date:Date.now()+index,
   performance:{schemaVersion:1,setType:'normal',toFailure:false,effort:null}});
  return {training,setId:'quick-set-2'};
 };
 for(const [rir,rpe] of [['0',10],['1',9],['2',8],['3',7]]){
  const {training,setId}=build();
  const app=createAppHarness(training,{storage:new Storage()});
  assert.match(app.html,/这个动作最后一组完成了吗/);
  assert.match(app.html,/还能做几次/);
  app.action('set-effort-quick',{set:setId,rir});
  const set=app.state.active.movements[0].sets.at(-1);
  assert.equal(set.performance.effort.kind,'exact');
  assert.equal(set.performance.effort.rpe,rpe);
  assert.ok(set.performance.effortBasis);
  assert.doesNotMatch(app.html,/这个动作最后一组完成了吗/);
 }
 const {training,setId}=build();
 const app=createAppHarness(training,{storage:new Storage()});
 app.action('set-effort-skip',{set:setId});
 assert.doesNotMatch(app.html,/这个动作最后一组完成了吗/);
 assert.equal(app.state.active.movements[0].sets.at(-1).performance.effort,null);
});

test('day recommendations work without any AI key or consent while the AI tab still asks for a key',()=>{
 const {training,plan}=dayFixture(),storage=new Storage();
 const app=createAppHarness(training,{storage});
 app.action('nav',{view:'ai'});
 assert.match(app.html,/填写 API Key/);
 app.action('day-open',{id:plan.id});
 app.action('ai-day-generate',{plan:plan.id,mode:'plan'});
 assert.ok(storage.getItem(AI_DAY_KEY));
 assert.equal(storage.getItem(AI_SETTINGS_KEY),null);
 assert.equal(app.modalOpen,false);
});
