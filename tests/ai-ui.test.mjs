import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,start,record,finish,pickDailyExercises,dayKey,KEY as TRAINING_KEY} from '../dist/data.js';
import {AI_CHAT_KEY,AI_SETTINGS_KEY,readAIChat,readAISettings,writeAISettings} from '../dist/ai-client.js';
import {AI_DAY_KEY} from '../dist/ai-day.js';
import {Storage,createAppHarness} from './helpers/app-harness.mjs';

const KEY='sk-local-test-123456';
const sse='data: {"choices":[{"delta":{"content":"分析完成"}}]}\n\ndata: [DONE]\n\n';
function fixture(){
 const training=initial();
 training.plans[0].exercises=[exercise('卧推',40)];
 start(training,training.plans[0].id);
 record(training,training.active.movements[0].id,8,40);
 finish(training);
 training.history[0].note='私人备注不要发送';
 return training;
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
  assert.equal(calls[0].options.headers.authorization,'Bearer '+KEY);
 }finally{globalThis.fetch=original;}
});

test('day recommendations ask for their own consent with the plan preview',()=>{
 const training=initial(),plan=training.plans[0];plan.exercises[1].optional=true;
 const storage=new Storage();writeAISettings(storage,{apiKey:KEY,model:'qwen-flash',consentAt:new Date().toISOString(),dayConsentAt:null});
 const app=createAppHarness(training,{storage});
 app.action('day-open',{id:plan.id});
 app.action('ai-day-generate',{plan:plan.id});
 assert.match(app.modalHtml,/启用 AI 今日推荐/);
 assert.match(app.modalHtml,/今日已选动作的最近 5 次逐组记录/);
 assert.match(app.modalHtml,/&lt;data&gt;/);
 app.modalAction('cancel');
 assert.equal(storage.getItem(AI_DAY_KEY),null);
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
 assert.match(app.html,/AI 今日推荐/);
 assert.match(app.html,/AI 生成今日推荐/);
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

test('day data carries goal, history, weekly volume and per-session stats',async()=>{
 const original=globalThis.fetch,calls=[];
 const training=initial(),plan=training.plans[0];
 const bench=exercise('卧推',50);bench.group='胸';plan.exercises=[bench];
 start(training,plan.id);
 for(let i=0;i<3;i++)record(training,training.active.movements[0].id,10,50);
 finish(training);
 const reply=JSON.stringify({summary:'数据',planWhy:'胸 3 组',exercises:[{id:bench.id,trend:'stable',sets:[{index:1,type:'working',weight:50,reps:10,rest:120,note:'RIR2'}],why:'50kg×10 [数据]',next:'加 2.5kg',evidence:[{ref:'ACSM2009',tag:'文献',claim:'负荷提高 2–10%'}]}]});
 const replySse='data: '+JSON.stringify({choices:[{delta:{content:reply}}]})+'\n\ndata: [DONE]\n\n';
 globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(replySse,{status:200});};
 try{
  const storage=new Storage();configured(storage);
  const app=createAppHarness(training,{storage});
  app.action('day-open',{id:plan.id});
  app.action('ai-day-generate',{plan:plan.id});
  await settle();
  const body=JSON.parse(calls[0].options.body);
  const user=(body.messages??[]).map(message=>message.content??'').join('\n');
  const match=user.match(/<data>\n([\s\S]*?)\n<\/data>/);
  const data=JSON.parse(match[1]);
  assert.equal(data.preferences.goal,'hypertrophy');
  assert.equal(data.history.totalSessions,1);
  assert.equal(data.weeklyVolume['胸'].setsLast7d,3);
  assert.equal(data.weeklyVolume['胸'].selectedToday,1);
  assert.equal(data.exercises[0].stats.length,1);
  assert.equal(data.exercises[0].stats[0].e1rm,null,'unknown load mode must not produce an external-load Epley estimate');
  assert.deepEqual(data.exercises[0].latestTopSet,{weight:50,reps:10});
  assert.equal(data.exercises[0].bestE1rmSet,null);
  assert.equal(data.exercises[0].stats[0].volumeLoad,1500);
  assert.equal(data.exercises[0].stats[0].avgReps,10);
  assert.equal(data.exercises[0].stats[0].avgRpe,null);
 }finally{globalThis.fetch=original;}
});

test('missing selected actions are retried once and merged into the draft',async()=>{
 const original=globalThis.fetch,calls=[];
 const training=initial(),plan=training.plans[0];
 const first=exercise('卧推',40),second={...exercise('飞鸟',15),optional:true},third=exercise('推肩',10);
 plan.exercises=[first,second,third];
 pickDailyExercises(training,plan,[second.id]);
 const perSet=(id,weight)=>({id,trend:'stable',sets:[{index:1,type:'working',weight,reps:8,rest:120}],why:'数据 [数据]',next:'下次加'});
 const sseFor=obj=>'data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(obj)}}]})+'\n\ndata: [DONE]\n\n';
 const firstReply=sseFor({summary:'第一批',exercises:[perSet(first.id,40)]});
 const retryReply=sseFor({summary:'补发',exercises:[perSet(third.id,10),perSet(second.id,15)]});
 globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(calls.length===1?firstReply:retryReply,{status:200});};
 try{
  const storage=new Storage();configured(storage);
  const app=createAppHarness(training,{storage});
  app.action('day-open',{id:plan.id});
  app.action('ai-day-generate',{plan:plan.id});
  await settle();
  assert.equal(calls.length,2);
  const draft=JSON.parse(storage.getItem(AI_DAY_KEY));
  assert.equal(draft.exercises.length,3);
  assert.equal(draft.exercises.every(row=>!String(row.why??'').startsWith('AI 未返回')),true);
  assert.equal(draft.exercises.find(row=>row.id===second.id).setPlan[0].weight,15);
 }finally{globalThis.fetch=original;}
});

test('AI day recommendation plans each selected set and can be edited, applied and cleared',async()=>{
 const original=globalThis.fetch,calls=[];
 const training=initial(),plan=training.plans[0];
 const bench=exercise('卧推',40),fly={...exercise('哑铃飞鸟',12),optional:true};
 plan.exercises=[bench,fly];
 pickDailyExercises(training,plan,[fly.id]);
 const perSet=id=>({id,trend:'progressing',sets:[{index:1,type:'working',weight:42.5,reps:8,rest:150},{index:2,type:'working',weight:42.5,reps:8,rest:150}],why:'40kg×8 达标 [经验]',next:'全部达标再加 2.5kg'});
 const reply=JSON.stringify({summary:'今天这样练',planWhy:'容量与恢复平衡',exercises:[perSet(bench.id),perSet(fly.id)]});
 const replySse='data: '+JSON.stringify({choices:[{delta:{content:reply}}]})+'\n\ndata: [DONE]\n\n';
 globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(replySse,{status:200});};
 try{
  const storage=new Storage();configured(storage);
  const app=createAppHarness(training,{storage});
  app.action('day-open',{id:plan.id});
  assert.match(app.html,/AI 今日推荐/);
  app.action('ai-day-generate',{plan:plan.id});
  await settle();
  assert.equal(calls.length,1);
  const requestText=JSON.stringify(JSON.parse(calls[0].options.body));
  assert.match(requestText,/<data>/);
  assert.match(requestText,/recent/);
  const draft=JSON.parse(storage.getItem(AI_DAY_KEY));
  assert.equal(draft.summary,'今天这样练');
  assert.equal(draft.exercises[0].setPlan.length,2);
  assert.equal(draft.exercises[0].setPlan[0].rest,150);
  assert.match(app.html,/休息 150s/);
  app.action('ai-day-apply',{plan:plan.id});
  const saved=JSON.parse(storage.getItem(TRAINING_KEY));
  assert.deepEqual(saved.plans[0].daily.ids,[fly.id]);
  assert.equal(saved.plans[0].daily.overrides[bench.id].setPlan.length,2);
  assert.equal(saved.plans[0].daily.overrides[bench.id].rest,150);
  assert.match(app.html,/休息 150 秒/);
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
 }finally{globalThis.fetch=original;}
});
