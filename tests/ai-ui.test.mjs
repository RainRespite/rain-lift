import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,start,record,finish,KEY as TRAINING_KEY} from '../dist/data.js';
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
  assert.match(app.modalHtml,/精简训练报告/);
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
 assert.match(app.modalHtml,/当前计划的动作清单/);
 assert.match(app.modalHtml,/&lt;plan&gt;/);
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

test('AI day recommendation can be generated, toggled, edited, applied and cleared',async()=>{
 const original=globalThis.fetch,calls=[];
 const training=initial(),plan=training.plans[0];
 plan.exercises=[exercise('卧推',40),{...exercise('哑铃飞鸟',12),optional:true}];
 const reply=JSON.stringify({summary:'今天这样练',exercises:[
  {id:plan.exercises[0].id,sets:4,reps:[6,7,8],weight:45,why:'加一点'},
  {id:plan.exercises[1].id,sets:2,reps:[10,11,12],weight:12,why:'收尾'}
 ]});
 const sse='data: '+JSON.stringify({choices:[{delta:{content:reply}}]})+'\n\ndata: [DONE]\n\n';
 globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(sse,{status:200});};
 try{
  const storage=new Storage();configured(storage);
  const app=createAppHarness(training,{storage});
  app.action('day-open',{id:plan.id});
  assert.match(app.html,/AI 今日推荐/);
  assert.match(app.html,/ai-day-generate/);
  app.action('ai-day-generate',{plan:plan.id});
  await settle();
  assert.equal(calls.length,1);
  const draft=JSON.parse(storage.getItem(AI_DAY_KEY));
  assert.equal(draft.summary,'今天这样练');
  assert.match(app.html,/今天这样练/);
  assert.match(app.html,/采用为今日计划/);
  const requestText=JSON.stringify(JSON.parse(calls[0].options.body));
  assert.match(requestText,/strict|JSON|fixed/);
  assert.match(requestText,/<evidence>/);
  assert.match(requestText,/<rules>/);
  assert.match(app.html,/推荐依据（训练科学）/);
  app.action('ai-day-apply',{plan:plan.id});
  const saved=JSON.parse(storage.getItem(TRAINING_KEY));
  assert.deepEqual(saved.plans[0].daily.ids,[plan.exercises[1].id]);
  assert.equal(saved.plans[0].daily.overrides[plan.exercises[0].id].target,4);
  assert.equal(saved.plans[0].daily.overrides[plan.exercises[1].id].weight,12);
  assert.match(app.html,/今日：4 组/);
  app.action('ai-day-toggle',{plan:plan.id,id:plan.exercises[1].id});
  assert.equal(JSON.parse(storage.getItem(AI_DAY_KEY)).exercises.find(row=>row.id===plan.exercises[1].id).include,false);
  app.action('ai-day-apply',{plan:plan.id});
  const withoutOptional=JSON.parse(storage.getItem(TRAINING_KEY));
  assert.deepEqual(withoutOptional.plans[0].daily.ids,[]);
  assert.ok(withoutOptional.plans[0].daily.overrides[plan.exercises[0].id]);
  app.action('ai-day-edit',{plan:plan.id,id:plan.exercises[0].id});
  assert.match(app.modalHtml,/调整今日推荐/);
  app.field('sets','5');app.field('weight','50');app.field('r0','5');app.field('r1','6');app.field('r2','8');
  app.submit();
  assert.equal(JSON.parse(storage.getItem(AI_DAY_KEY)).exercises[0].sets,5);
  app.action('ai-day-apply',{plan:plan.id});
  assert.equal(JSON.parse(storage.getItem(TRAINING_KEY)).plans[0].daily.overrides[plan.exercises[0].id].target,5);
  app.action('ai-day-clear');
  assert.equal(storage.getItem(AI_DAY_KEY),null);
  app.action('day-clear-overrides',{plan:plan.id});
  assert.equal(JSON.parse(storage.getItem(TRAINING_KEY)).plans[0].daily,undefined);
 }finally{globalThis.fetch=original;}
});
