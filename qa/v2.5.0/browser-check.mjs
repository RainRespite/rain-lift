import {readFileSync, writeFileSync, rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initial,exercise,putLibraryExercise,start,record,finish,dayKey} from '../../dist/data.js';

const ROOT=fileURLToPath(new URL('../../',import.meta.url));
const CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT=9352;
const PAGE='http://127.0.0.1:8774/dist/index.html';
const PROFILE='/tmp/rainlift-chrome-v250';
const OUT=fileURLToPath(new URL('./browser/',import.meta.url));
const {version}=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8'));

const now=Date.now(),DAY=86400000;
const training=initial(),plan=training.plans[0];
plan.name='胸';
const bench={...exercise('器械卧推',40,[6,8,10],300),group:'胸',step:5,target:4};
const upper={...exercise('器械上胸',20,[8,10,12],180),group:'胸',step:5,target:4};
plan.exercises=[bench,upper];
function addHistory(daysAgo,entries){
 start(training,plan.id);
 const started=now-daysAgo*DAY;
 for(const [exerciseID,sets] of Object.entries(entries)){
  const movement=training.active.movements.find(item=>item.exercise.id===exerciseID);
  for(const [index,entry] of sets.entries()){
   record(training,movement.id,entry.reps,entry.weight,false,started+index*1000,{schemaVersion:1,mode:'external',unit:'kg'});
  }
 }
 finish(training);
 const session=training.history[0];
 session.started=started;session.ended=started+3600000;
 for(const movement of session.movements)for(const set of movement.sets)set.date=started+1000;
}
addHistory(6,{[bench.id]:[{weight:65,reps:10},{weight:65,reps:10},{weight:65,reps:10},{weight:60,reps:10}]});
addHistory(28,{[bench.id]:[{weight:70,reps:8},{weight:70,reps:8},{weight:70,reps:8}]});
addHistory(36,{[bench.id]:[{weight:70,reps:7},{weight:70,reps:7},{weight:70,reps:7}]});
addHistory(44,{[upper.id]:[{weight:75,reps:10},{weight:75,reps:7},{weight:65,reps:8},{weight:60,reps:8},{weight:60,reps:8}]});
addHistory(36,{[upper.id]:[{weight:70,reps:10},{weight:70,reps:10},{weight:70,reps:12}]});
addHistory(28,{[upper.id]:[{weight:80,reps:8},{weight:80,reps:10},{weight:80,reps:8}]});
addHistory(22,{[upper.id]:[{weight:70,reps:8},{weight:70,reps:10}]});
const fly={...exercise('哑铃飞鸟',10,[12,15,20],90),group:'胸',step:2.5,target:3};
putLibraryExercise(training,fly);
training.plans=[plan];
const seed={'rainlift.web.v2':JSON.stringify(training),'rainlift.exercise-meta.v2':JSON.stringify({format:'rainlift-exercise-meta',version:1,entries:[],defaultLoadType:'external'}),'rainlift.ai.chat.v1':'[]'};

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const lines=[];
const log=(...parts)=>{const line=parts.join(' ');lines.push(line);console.log(line);};
let qaFailed=false;
rmSync(PROFILE,{recursive:true,force:true});
const server=spawn('python3',['-m','http.server','8774','--bind','127.0.0.1','--directory',ROOT],{cwd:ROOT,stdio:'ignore'});
const chrome=spawn(CHROME,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',`--remote-debugging-port=${PORT}`,`--user-data-dir=${PROFILE}`,'about:blank'],{stdio:'ignore'});

async function target(){
 for(let i=0;i<160;i++){
  try{
   const list=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
   const page=list.find(item=>item.type==='page'&&item.webSocketDebuggerUrl);
   if(page)return page;
  }catch{}
  await sleep(250);
 }
 throw new Error('Chrome DevTools endpoint never came up');
}
let ws,nextId=1;
const pending=new Map(),events=[],errors=[];
function send(method,params={}){
 const id=nextId++;
 ws.send(JSON.stringify({id,method,params}));
 return new Promise((resolve,reject)=>pending.set(id,{resolve,reject}));
}
async function evaluate(body){
 const result=await send('Runtime.evaluate',{expression:`(async()=>{${body}})()`,awaitPromise:true,returnByValue:true});
 if(result.exceptionDetails)throw new Error('page error: '+JSON.stringify(result.exceptionDetails.exception?.description??result.exceptionDetails.text));
 return result.result.value;
}
async function shot(name){
 const result=await send('Page.captureScreenshot',{format:'png'});
 writeFileSync(OUT+name+'.png',Buffer.from(result.data,'base64'));
 log('screenshot → qa/v2.5.0/browser/'+name+'.png');
}
async function click(selector,label=selector){
 const found=await evaluate(`const el=document.querySelector(${JSON.stringify(selector)}); if(!el)return false; el.click(); return true;`);
 if(!found)throw new Error('找不到：'+label);
 await sleep(220);
 log('点击「'+label+'」');
}
async function waitFor(check,label,ms=8000){
 for(let i=0;i*200<ms;i++){
  if(await evaluate(check))return true;
  await sleep(200);
 }
 throw new Error('等待超时：'+label);
}

try{
 const page=await target();
 ws=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 ws.onmessage=event=>{
  const message=JSON.parse(event.data);
  if(message.id&&pending.has(message.id)){
   const request=pending.get(message.id);pending.delete(message.id);
   message.error?request.reject(new Error(JSON.stringify(message.error))):request.resolve(message.result);
  }else if(message.method){
   events.push(message.method);
   if(message.method==='Runtime.exceptionThrown')errors.push(message.params?.exceptionDetails?.exception?.description??message.params?.exceptionDetails?.text??'unknown exception');
  }
 };
 await send('Page.enable');await send('Runtime.enable');
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`
  const seed=${JSON.stringify(seed)};
  for(const [key,value] of Object.entries(seed))localStorage.setItem(key,value);
  window.__aiCalls=0;
  const original=window.fetch;
  window.fetch=(url,options)=>{
   const target=String(url?.url??url);
   if(target.includes('dashscope')){window.__aiCalls++;return Promise.reject(new Error('browser QA: model must not be called'));}
   return original(url,options);
  };
 `});
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
 await send('Page.navigate',{url:PAGE});
 for(let i=0;i<100&&(await evaluate('return document.querySelectorAll(".bottom button").length'))<5;i++)await sleep(200);
 await sleep(400);

 log(`== Rain Lift v${version} 今日推荐本地规则核验（iPhone 390×844 视口，headless）==`);
 log('入口：'+PAGE+'（预置合成胸计划 2 个固定动作、1 个库动作与历史；未保存任何 AI Key）');

 log('\n[1] 今日推荐：无需 Key/联网，点击即出');
 await click('[data-action="nav"][data-view="today"]','训练');
 await click('[data-action="day-open"]','今日训练');
 await waitFor('return document.querySelector("main").innerText.includes("生成今日推荐")','今日推荐入口');
 log('页面有本地规则说明：'+await evaluate('return document.querySelector("main").innerText.includes("不需要联网或 API Key")'));
 await click('[data-action="ai-day-generate"][data-mode="plan"]','生成今日推荐');
 await waitFor('return (()=>{const d=JSON.parse(localStorage.getItem("rainlift.ai.day.v1")||"null");return !!d&&d.version===2&&d.source==="local"})()','本地草稿');
 const draft=await evaluate('return JSON.parse(localStorage.getItem("rainlift.ai.day.v1"))');
 log('草稿版本/来源：'+draft.version+' / '+draft.source+'；总览：'+draft.summary);
 log('逐组计划：'+draft.exercises.map(row=>row.name+' '+(row.setPlan??[]).map(set=>set.weight+'×'+set.reps).join('/')+'（'+row.rest+'s，'+row.setPlan[0].note+'）').join(' | '));
 log('理由与进阶：'+draft.exercises.map(row=>row.name+'：'+row.why+' / '+row.next).join(' | '));
 log('文献条数：'+draft.exercises.map(row=>row.name+'='+(row.evidence??[]).length).join('、'));
 log('模型请求数：'+await evaluate('return window.__aiCalls'));
 await shot('01-local-plan');

 log('\n[2] 相同输入重复生成结果一致');
 const first=JSON.stringify(draft.exercises);
 await click('[data-action="ai-day-regenerate"]','重新生成');
 await sleep(250);
 const second=await evaluate('return JSON.stringify(JSON.parse(localStorage.getItem("rainlift.ai.day.v1")).exercises)');
 log('重复生成一致：'+(first===second));

 log('\n[3] 采用为今日计划并进入训练');
 await click('[data-action="ai-day-apply"]','采用为今日计划');
 await waitFor('return !!JSON.parse(localStorage.getItem("rainlift.web.v2")).plans[0].daily?.overrides','写入今日覆盖');
 const daily=await evaluate('return JSON.parse(localStorage.getItem("rainlift.web.v2")).plans[0].daily');
 log('今日覆盖动作数：'+Object.keys(daily.overrides).length+'；卧推逐组：'+daily.overrides[Object.keys(daily.overrides)[0]].setPlan.map(set=>set.weight+'×'+set.reps).join('/'));
 await shot('02-applied-day');
 await click('[data-action="start"]','开始训练');
 await waitFor('return document.querySelector("main").innerText.includes("今日推荐")&&document.querySelector("main").innerText.includes("剩 ")','训练页逐组推荐');
 log('训练页显示逐组推荐：true');
 await shot('03-training-plan');

 log('\n[4] 最后一组完成后一键记录余力');
 const movementInfo=await evaluate('return (()=>{const d=JSON.parse(localStorage.getItem("rainlift.web.v2"));const m=d.active.movements[0];return {id:m.id,name:m.exercise.name,target:m.exercise.target,reps:m.exercise.reps[0]};})()');
 for(let i=0;i<movementInfo.target;i++){
  await click(`[data-action="record"][data-reps="${movementInfo.reps}"]`,'记录一组 '+movementInfo.name);
  await sleep(720);
  await evaluate('const b=document.querySelector("[data-action=rest-end]"); if(b)b.click();');
  await sleep(80);
 }
 await waitFor('return document.querySelector("main").innerText.includes("这个动作最后一组完成了吗")','余力提示');
 log('余力提示出现：true');
 await evaluate('document.querySelector(".effort-prompt")?.scrollIntoView({block:"center"});');
 await sleep(150);
 await shot('04-effort-prompt');
 await click('[data-action="set-effort-quick"][data-rir="1"]','还能做 1 次');
 await waitFor('return (()=>{const d=JSON.parse(localStorage.getItem("rainlift.web.v2"));const m=d.active?.movements[0];const set=m?.sets.at(-1);return set?.performance?.effort?.rpe===9})()','写入 RPE9');
 log('写入 effort.rpe=9：true；提示消失：'+await evaluate('return !document.querySelector("main").innerText.includes("这个动作最后一组完成了吗")'));

 log('\n[5] 记录页动作级基线开关');
 await evaluate('document.querySelector("[data-action=history-open]").click()');
 await waitFor('return document.querySelector("main").innerText.includes("今日推荐基线")','基线面板');
 log('基线面板出现：true');
 await shot('05-baseline-panel');
 await click('.baseline-card [data-action="ai-baseline-toggle"]','换了器械/放慢节奏');
 await waitFor('return !!localStorage.getItem("rainlift.ai.baseline.v1")','写入基线排除');
 const baseline=await evaluate('return JSON.parse(localStorage.getItem("rainlift.ai.baseline.v1"))');
 log('排除记录数：'+Object.values(baseline.excluded).reduce((n,map)=>n+Object.keys(map).length,0)+'；按钮状态：'+await evaluate('return document.querySelector("main").innerText.includes("已排除：换了器械/放慢")'));
 await shot('06-baseline-marked');

 log('\n[6] 回到今日推荐：显示被排除记录并可撤销');
 await click('[data-action="nav"][data-view="today"]','训练');
 await click('[data-action="finish"]','结束训练');
 await waitFor('return document.querySelector("#modal").open===true','结束确认');
 await click('[data-modal="confirm"]','保存并结束');
 await waitFor('return document.querySelector("[data-action=day-open]")!==null','回到训练首页');
 await click('[data-action="day-open"]','今日训练');
 await click('[data-action="ai-day-generate"][data-mode="plan"]','生成今日推荐');
 await waitFor('return (()=>{const d=JSON.parse(localStorage.getItem("rainlift.ai.day.v1")||"null");return !!d&&Array.isArray(d.exclusions)&&d.exclusions.length===1})()','排除记录展示');
 const excluded=await evaluate('return JSON.parse(localStorage.getItem("rainlift.ai.day.v1")).exclusions[0]');
 log('推荐中显示已排除：'+excluded.date+' '+excluded.exerciseName+' '+excluded.sets);
 log('页面提示：'+await evaluate('return document.querySelector("main").innerText.includes("已排除出能力估算")'));
 await shot('07-excluded-draft');
 await click('.ai-day-excluded [data-action="ai-baseline-toggle"]','撤销排除');
 await waitFor('return (()=>{const d=JSON.parse(localStorage.getItem("rainlift.ai.day.v1")||"null");return !!d&&Array.isArray(d.exclusions)&&d.exclusions.length===0})()','撤销后重新生成');
 log('撤销后基线为空：'+await evaluate('return Object.keys(JSON.parse(localStorage.getItem("rainlift.ai.baseline.v1")||"{}").excluded||{}).length===0'));

 log('\n[7] 按动作库本地生成');
 await click('[data-action="ai-day-clear"]','清除推荐');
 await click('[data-action="ai-day-mode"][data-mode="library"]','按动作库');
 await waitFor('return document.querySelector("[data-action=ai-day-generate][data-mode=library]")!==null','动作库生成按钮');
 await click('[data-action="ai-day-count"][data-count="2"]','2 个');
 await click('[data-action="ai-day-generate"][data-mode="library"]','按动作库生成推荐');
 await waitFor('return (()=>{const d=JSON.parse(localStorage.getItem("rainlift.ai.day.v1")||"null");return !!d&&d.version===2&&d.mode==="library"})()','本地动作库草稿');
 const libraryDraft=await evaluate('return JSON.parse(localStorage.getItem("rainlift.ai.day.v1"))');
 log('动作库草稿：'+libraryDraft.exercises.map(row=>row.name+' '+(row.setPlan??[]).map(set=>set.weight+'×'+set.reps).join('/')).join('、')+'；跳过固定：'+libraryDraft.skipFixed.length);
 log('模型请求数仍为：'+await evaluate('return window.__aiCalls'));
 await shot('08-library-local');

 log('\n[8] 旧版 v1 模型草稿被丢弃并提示重新生成');
 await evaluate(`(()=>{const planId=JSON.parse(localStorage.getItem('rainlift.web.v2')).plans[0].id;const d=JSON.parse(localStorage.getItem('rainlift.web.v2'));const btn=d.plans[0].exercises[0];localStorage.setItem('rainlift.ai.day.v1',JSON.stringify({format:'rainlift-ai-day',version:1,planID:planId,date:${JSON.stringify(dayKey())},summary:'旧AI草稿',exercises:[{id:btn.id,sets:5,weight:99,setPlan:[{index:1,type:'working',weight:99,reps:1,rest:60}]}]}));})()`);
 await send('Page.reload');
 for(let i=0;i<100&&(await evaluate('return document.querySelectorAll(".bottom button").length'))<5;i++)await sleep(200);
 await sleep(350);
 await click('[data-action="nav"][data-view="today"]','训练');
 await click('[data-action="day-open"]','今日训练');
 await waitFor('return document.querySelector("main").innerText.includes("旧版草稿已失效，已重新生成")','旧草稿提示');
 const regenerated=await evaluate('return JSON.parse(localStorage.getItem("rainlift.ai.day.v1")||"null")');
 log('旧草稿提示：true；重新生成版本：'+regenerated?.version+'；旧摘要消失：'+await evaluate('return !document.querySelector("main").innerText.includes("旧AI草稿")'));
 await shot('09-legacy-regenerated');

 log('\n[9] 版本、控制台与布局');
 await click('[data-action="nav"][data-view="settings"]','设置');
 log('设置页显示版本 '+version+'：'+await evaluate(`return document.querySelector("main").innerText.includes(${JSON.stringify(version)})`));
 log('模型请求总数：'+await evaluate('return window.__aiCalls'));
 log('Runtime 异常事件：'+events.filter(method=>method==='Runtime.exceptionThrown').length+(errors.length?' ('+errors.join(' || ')+')':''));
 log('横向溢出：'+await evaluate('return document.documentElement.scrollWidth>window.innerWidth'));
}catch(error){
 qaFailed=true;
 log('!! 核验中断：'+(error?.message??error));
 log('运行时异常：'+(errors.join(' || ')||'(none)'));
 log('最后一次页面文本：'+await evaluate('return document.querySelector("main")?.innerText.replace(/\\n+/g," | ")').catch(()=>'(读不到)'));
}finally{
 writeFileSync(fileURLToPath(new URL('./browser.txt',import.meta.url)),lines.join('\n')+'\n');
 chrome.kill('SIGKILL');
 server.kill('SIGKILL');
 process.exitCode=qaFailed?1:0;
}
