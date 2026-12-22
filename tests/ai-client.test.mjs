import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../dist/data.js';
import {exportFull,parseFull,restoreFull} from '../dist/backup.js';
import {AI_BASELINE_KEY,readBaseline,setBaselineExclusion,writeBaseline} from '../dist/ai-baseline.js';
import {
 AI_CHAT_KEY,AI_CHAT_LIMIT,AI_SETTINGS_KEY,aiErrorMessage,clearAISettings,createSSEParser,
 maskKey,readAIChat,readAISettings,streamChat,writeAIChat,writeAISettings
} from '../dist/ai-client.js';
import {Storage} from './helpers/app-harness.mjs';

const KEY='sk-test-abcdef123456';

test('AI settings are trimmed, validated and masked without exposing the key',()=>{
 const storage=new Storage();
 assert.equal(readAISettings(storage),null);
 writeAISettings(storage,{apiKey:'  '+KEY+'  ',model:'  qwen-plus ',consentAt:'2026-11-29T00:00:00Z'});
 const saved=readAISettings(storage);
 assert.equal(saved.apiKey,KEY);
 assert.equal(saved.model,'qwen-plus');
 assert.equal(saved.consentAt,'2026-11-29T00:00:00Z');
 const raw=storage.getItem(AI_SETTINGS_KEY);
 assert.match(raw,/"apiKey":"sk-test-abcdef123456"/);
 assert.equal(maskKey(KEY),'sk-…3456');
 assert.equal(maskKey(KEY).includes('abcdef'),false);
 storage.setItem(AI_SETTINGS_KEY,JSON.stringify({apiKey:'',model:'qwen-flash'}));
 assert.equal(readAISettings(storage),null);
 storage.setItem(AI_SETTINGS_KEY,'not-json');
 assert.equal(readAISettings(storage),null);
 assert.throws(()=>writeAISettings(storage,{apiKey:''}),/API Key/);
});

test('AI chat is capped and invalid entries are discarded',()=>{
 const storage=new Storage();
 writeAIChat(storage,Array.from({length:AI_CHAT_LIMIT+5},(_,i)=>({role:i%2?'assistant':'user',content:'m'+i,at:i})));
 const chat=readAIChat(storage);
 assert.equal(chat.length,AI_CHAT_LIMIT);
 assert.equal(chat[0].content,'m5');
 writeAIChat(storage,[{role:'system',content:'ignored'},{role:'user',content:'ok',at:1},{role:'assistant',content:'',at:2}]);
 assert.deepEqual(readAIChat(storage).map(item=>item.content),['ok']);
});

test('SSE parser handles split chunks, CRLF and multiple events',()=>{
 const events=[];const parser=createSSEParser(data=>events.push(data));
 parser.push('data: {"choices"');
 parser.push(':[{"delta":{"content":"你"}}]}\r\n\r\ndata: [DONE]\n');
 parser.push('data: tail\n');
 parser.flush();
 assert.deepEqual(events,['{"choices":[{"delta":{"content":"你"}}]}','[DONE]','tail']);
});

test('streamChat streams deltas and sends only the key in the authorization header',async()=>{
 let captured=null;
 const sse=[
  'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
  'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
  'data: [DONE]\n\n'
 ].join('');
 const fetchImpl=async(url,options)=>{captured={url,options};return new Response(sse,{status:200,headers:{'content-type':'text/event-stream'}});};
 const deltas=[];
 const result=await streamChat({apiKey:KEY,model:'qwen-flash',messages:[{role:'user',content:'分析'}],fetchImpl,onDelta:delta=>deltas.push(delta)});
 assert.equal(result.text,'你好');
 assert.deepEqual(deltas,['你','好']);
 assert.equal(captured.url,'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
 assert.equal(captured.options.headers.authorization,'Bearer '+KEY);
 assert.equal(captured.url.includes(KEY),false);
 const body=JSON.parse(captured.options.body);
 assert.equal(body.stream,true);
 assert.equal(body.model,'qwen-flash');
 assert.equal(body.enable_thinking,false);
 assert.equal(JSON.stringify(body).includes(KEY),false);
});

test('streamChat reports HTTP errors with a redacted key',async()=>{
 const fetchImpl=async()=>new Response(JSON.stringify({error:{message:'Invalid API-key '+KEY}}),{status:401,headers:{'content-type':'application/json'}});
 await assert.rejects(streamChat({apiKey:KEY,model:'qwen-flash',messages:[{role:'user',content:'x'}],fetchImpl}),error=>{
  assert.equal(error.status,401);
  assert.match(error.message,/API Key 无效/);
  assert.match(error.message,/sk-\*\*\*/);
  assert.equal(error.message.includes(KEY),false);
  return true;
 });
 assert.match(aiErrorMessage(429,'',KEY),/额度/);
});

test('an empty streaming answer is an explicit error rather than a silent success',async()=>{
 const fetchImpl=async()=>new Response('data: {"choices":[{"delta":{}}]}\n\ndata: [DONE]\n',{status:200});
 await assert.rejects(streamChat({apiKey:KEY,model:'qwen-flash',messages:[{role:'user',content:'x'}],fetchImpl}),/没有返回内容/);
});

test('clearing AI settings removes both the key and the local chat',()=>{
 const storage=new Storage();
 writeAISettings(storage,{apiKey:KEY,model:'qwen-flash'});
 writeAIChat(storage,[{role:'user',content:'hi',at:1}]);
 clearAISettings(storage);
 assert.equal(storage.getItem(AI_SETTINGS_KEY),null);
 assert.equal(storage.getItem(AI_CHAT_KEY),null);
});

test('full backups never include the AI key or chat partitions',()=>{
 const storage=new Storage();
 writeAISettings(storage,{apiKey:KEY,model:'qwen-flash'});
 writeAIChat(storage,[{role:'user',content:'private chat',at:1}]);
 const backup=exportFull(storage,initial());
 const raw=JSON.stringify(backup);
 assert.equal(raw.includes(KEY),false);
 assert.equal(raw.includes('private chat'),false);
 assert.equal(Object.hasOwn(backup.parts,AI_SETTINGS_KEY),false);
 assert.equal(Object.hasOwn(backup.parts,AI_CHAT_KEY),false);
});

test('full backups include baseline exclusions while still excluding AI settings, chat and keys',()=>{
 const storage=new Storage(),training=initial();
 writeAISettings(storage,{apiKey:KEY,model:'qwen-flash'});
 writeAIChat(storage,[{role:'user',content:'private chat',at:1}]);
 writeBaseline(storage,setBaselineExclusion({format:'rainlift-ai-baseline',version:1,excluded:{}},'exercise-1','session-1',true));
 const backup=exportFull(storage,training);
 const raw=JSON.stringify(backup);
 assert.equal(raw.includes(KEY),false);
 assert.equal(raw.includes('private chat'),false);
 assert.equal(Object.hasOwn(backup.parts,AI_SETTINGS_KEY),false);
 assert.equal(Object.hasOwn(backup.parts,AI_CHAT_KEY),false);
 assert.match(backup.parts[AI_BASELINE_KEY],/exercise-1/);
 const target=new Storage();
 restoreFull(target,parseFull(JSON.stringify(backup)));
 assert.equal(readBaseline(target).excluded['exercise-1']['session-1'],true);
});
