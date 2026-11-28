import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,start,record,finish} from '../dist/data.js';
import {AI_CHAT_KEY,AI_SETTINGS_KEY,readAIChat,readAISettings,writeAISettings} from '../dist/ai-client.js';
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
const configured=(storage,{consent=true}={})=>writeAISettings(storage,{apiKey:KEY,model:'qwen-flash',consentAt:consent?new Date().toISOString():null});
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
