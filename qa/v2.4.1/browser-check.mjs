import {mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initial,exercise,putLibraryExercise,start,record,finish,dayKey} from '../../dist/data.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9350;
const PAGE = 'http://127.0.0.1:8772/dist/index.html';
const PROFILE = '/tmp/rainlift-chrome-1202-v230';
const OUT = fileURLToPath(new URL('./browser/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const training = initial();
const plan = training.plans[0];
plan.name = '胸';
const fixedA = exercise('器械卧推', 40, [8, 10, 12]);
const fixedB = exercise('器械上胸', 50, [8, 10, 12]);
fixedA.group = '胸'; fixedB.group = '胸';
const fly = exercise('哑铃飞鸟', 10, [12, 15, 20]);
const cable = exercise('绳索夹胸', 15, [12, 15, 20]);
fly.group = '胸'; cable.group = '胸';
plan.exercises = [fixedA, fixedB, fly];
const past = Date.now() - 86400000;
start(training, plan.id);
const movement = training.active.movements.find(item => item.exercise.id === fly.id);
for (let i = 0; i < 3; i++) record(training, movement.id, 10, 30, false, past + i * 1000, {schemaVersion: 1, mode: 'external', unit: 'kg'});
finish(training);
training.history[0].started = past;
training.history[0].ended = past + 60000;
for (const item of training.history[0].movements) for (const set of item.sets) set.date = past + 1000;
plan.exercises = [fixedA, fixedB];
putLibraryExercise(training, fly);
putLibraryExercise(training, cable);
plan.daily = {date: dayKey(Date.now()), ids: [fly.id, cable.id]};
const seed = {
  'rainlift.web.v2': JSON.stringify(training),
  'rainlift.ai.settings.v1': JSON.stringify({apiKey: 'sk-local-browser-test', model: 'qwen-flash', consentAt: new Date().toISOString(), dayConsentAt: new Date().toISOString()}),
  'rainlift.ai.chat.v1': '[]'
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const lines = [];
const log = (...parts) => { const line = parts.join(' '); lines.push(line); console.log(line); };
let qaFailed = false;

rmSync(PROFILE, { recursive: true, force: true });
const server = spawn('python3', ['-m', 'http.server', '8772', '--bind', '127.0.0.1', '--directory', ROOT], { cwd: ROOT, stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });

async function target() {
  for (let i = 0; i < 160; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(item => item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('Chrome DevTools endpoint never came up');
}

let ws;
let nextId = 1;
const pending = new Map();
const events = [];
const errors = [];
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evaluate(body) {
  const result = await send('Runtime.evaluate', { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error('page error: ' + JSON.stringify(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text));
  return result.result.value;
}
async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(OUT + name + '.png', Buffer.from(result.data, 'base64'));
  log('screenshot → qa/v2.4.1/browser/' + name + '.png');
}
async function clickText(selector, label) {
  const found = await evaluate(`
    const el=[...document.querySelectorAll('${selector}')].find(node=>node.textContent.replace(/\\s+/g,' ').trim().includes('${label}'));
    if(!el) return false; el.click(); return true;`);
  if (!found) throw new Error('找不到按钮：' + label);
  await sleep(320);
  log(`点击「${label}」`);
}
async function waitFor(check, label, ms = 8000) {
  for (let i = 0; i * 200 < ms; i++) {
    if (await evaluate(check)) return true;
    await sleep(200);
  }
  throw new Error('等待超时：' + label);
}

try {
  const page = await target();
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
    } else if (message.method) {
      events.push(message.method);
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params?.exceptionDetails?.exception?.description ?? message.params?.exceptionDetails?.text ?? 'unknown exception');
    }
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const seed=${JSON.stringify(seed)};
    for(const [key,value] of Object.entries(seed))localStorage.setItem(key,value);
    window.__aiCalls=0;
    window.__aiBodies=[];
    const original=window.fetch;
    window.fetch=(url,options)=>{
      const target=String(url?.url??url);
      if(!target.includes('dashscope'))return original(url,options);
      window.__aiCalls++;
      let body={};try{body=JSON.parse(options?.body??'{}');}catch{}
      window.__aiBodies.push(body);
      const user=(body.messages??[]).map(message=>message.content??'').join('\\n');
      let content='简短回答：保持 42.5kg，做 3 组。';
      if(user.includes('<data>')){
        window.__dataCalls=(window.__dataCalls||0)+1;
        const match=user.match(/<data>\\n([\\s\\S]*?)\\n<\\/data>/);
        let data={exercises:[]};try{data=match?JSON.parse(match[1]):data;}catch{}
        const list=(data.exercises??[]).filter((item,index)=>window.__dataCalls>1||index<2);
        window.__aiDebug=window.__aiDebug||[];window.__aiDebug.push({n:window.__dataCalls,inIds:(data.exercises??[]).map(item=>item.id),outIds:list.map(item=>item.id)});
        content=JSON.stringify({summary:'逐组计划',planWhy:'容量与恢复平衡',exercises:list.map(item=>({id:item.id,trend:'stable',sets:[{index:1,type:'working',weight:item.defaultWeight,reps:item.repRange?.[0]??8,rest:150},{index:2,type:'working',weight:item.defaultWeight,reps:item.repRange?.[0]??8,rest:150}],why:'最近 40kg×10 [数据] [经验]',evidence:[{ref:'ACSM2009',tag:'文献',claim:'负荷提高 2–10%'}],next:'全部达标再加一个步进'}))});
      }else if(user.includes('<candidates>')){
        const db=JSON.parse(localStorage.getItem('rainlift.web.v2'));
        const picks=(db.library??[]).filter(item=>item.group==='胸').slice(0,2);
        content=JSON.stringify({summary:'动作库推荐',exercises:picks.map(item=>({id:item.id,sets:3,reps:[8,10,12],weight:item.weight+500,why:'库测试'}))});
      }
      const sse='data: '+JSON.stringify({choices:[{delta:{content}}]})+'\\n\\ndata: [DONE]\\n\\n';
      return Promise.resolve(new Response(sse,{status:200,headers:{'content-type':'text/event-stream'}}));
    };
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: PAGE });
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await sleep(400);

  log('== Rain Lift v2.4.1 动作库推荐核验（iPhone 390×844 视口，' + await evaluate('return navigator.userAgent') + ' headless）==');
  log('入口：' + PAGE + '（预置胸计划 2 个固定动作、2 个库动作、1 条库动作历史与假 AI 响应）');

  log('\n[1] 计划模式：首轮只返回 2 个动作，验证自动补发');
  await clickText('[data-action="nav"][data-view="today"]', '训练');
  await clickText('[data-action="day-open"]', '今日训练');
  await waitFor('return document.querySelector("main").innerText.includes("AI 今日推荐")', '今日推荐卡片');
  log('头部显示今日已选：' + await evaluate('return document.querySelector("main").innerText.includes("今日已选 2")'));
  await clickText('[data-action="ai-day-mode"]', '按计划');
  log('按计划头部显示今日已选：' + await evaluate('return document.querySelector("main").innerText.includes("今日已选 2")'));
  await clickText('[data-action="ai-day-generate"]', 'AI 生成今日推荐');
  await waitFor('return document.querySelector("main").innerText.includes("逐组计划")', '逐组推荐生成');
  await waitFor('return (()=>{const d=JSON.parse(localStorage.getItem("rainlift.ai.day.v1")||"null");return !!d&&d.exercises.length>=4&&d.exercises.every(r=>r.setPlan&&r.setPlan.length)})()', '补发合并完成');
  const planDraft = await evaluate(`return JSON.parse(localStorage.getItem('rainlift.ai.day.v1'))`);
  log('计划模式草稿：' + planDraft.exercises.map(row => row.name + ' ' + (row.setPlan?.length ?? 0) + '组').join('、'));
  log('每个动作都有逐组推荐：' + planDraft.exercises.every(row => Array.isArray(row.setPlan) && row.setPlan.length));
  log('AI 请求数（含补发）：' + await evaluate('return window.__aiCalls'));
  log('草稿原因：' + planDraft.exercises.map(row => row.name + '：' + String(row.why ?? '').slice(0, 14)).join(' | '));
  log('没有默认兜底动作：' + planDraft.exercises.every(row => !String(row.why ?? '').startsWith('AI 未返回')));
  log('页面显示逐组休息：' + await evaluate('return document.querySelector("main").innerText.includes("休息 150s")'));
  const planBodies = await evaluate('return window.__aiBodies');
  const planText = (planBodies.find(body => JSON.stringify(body).includes('<data>'))?.messages ?? []).map(message => message.content ?? '').join('\n');
  log('请求含 data 与逐组历史：' + (planText.includes('<data>') && planText.includes('"recent"')));
  log('请求含 goal/history/weeklyVolume/stats：' + ['"goal"', '"history"', '"weeklyVolume"', '"stats"'].every(key => planText.includes(key)));
  log('请求含 e1rm：' + planText.includes('"e1rm"'));
  log('草稿含 evidence：' + planDraft.exercises.some(row => Array.isArray(row.evidence) && row.evidence.length));
  log('卡片显示文献 id：' + await evaluate('return document.querySelector("main").innerText.includes("ACSM2009")'));
  log('请求含今日已选名称：' + (planText.includes('哑铃飞鸟') && planText.includes('绳索夹胸')));
  await shot('01-plan-sets');
  await clickText('[data-action="ai-day-clear"]', '清除推荐');

  log('\n[2] 动作库模式入口');
  log('默认模式含按计划按钮：' + await evaluate('return [...document.querySelectorAll("[data-action=ai-day-mode]")].some(b=>b.dataset.mode==="plan")'));
  await clickText('[data-action="ai-day-mode"]', '按动作库');
  await waitFor('return document.querySelector("main").innerText.includes("AI 从动作库推荐")', '动作库生成按钮');
  log('主类含胸：' + await evaluate('return [...document.querySelectorAll("[data-action=ai-day-group]")].some(b=>b.dataset.group==="胸")'));
  log('默认选中胸：' + await evaluate('return document.querySelector("[data-action=ai-day-group][data-group=胸]")?.classList.contains("selected")'));
  log('数量按钮：' + await evaluate('return [...document.querySelectorAll("[data-action=ai-day-count]")].map(b=>b.dataset.count).join(",")'));
  await shot('01-library-panel');

  log('\n[3] 生成动作库推荐');
  await clickText('[data-action="ai-day-generate"]', 'AI 从动作库推荐');
  await waitFor('return document.querySelector("main").innerText.includes("动作库推荐")', '推荐生成');
  const draft = await evaluate(`return JSON.parse(localStorage.getItem('rainlift.ai.day.v1'))`);
  log('草稿模式：' + draft.mode);
  log('推荐动作：' + draft.exercises.map(row => row.name + ' ' + row.sets + '组 ' + row.weight + row.unit).join('、'));
  log('跳过固定动作数：' + draft.skipFixed.length);
  const bodies = await evaluate('return window.__aiBodies');
  const libraryBody = bodies.find(body => JSON.stringify(body).includes('<candidates>')) ?? {};
  const libraryText = (libraryBody.messages ?? []).map(message => message.content ?? '').join('\n');
  log('请求含 candidates：' + libraryText.includes('<candidates>'));
  log('请求含主类：' + libraryText.includes('"group":"胸"'));
  log('请求含 evidence：' + libraryText.includes('<evidence>'));
  log('请求含 rules：' + libraryText.includes('<rules>'));
  log('系统提示限定候选 id：' + libraryText.includes('只能使用 <candidates> 里给出的动作 id'));
  log('页面显示动作库徽标：' + await evaluate('return document.querySelector("main").innerText.includes("动作库")'));
  await shot('02-library-draft');

  log('\n[4] 采用后当天跳过固定动作');
  await clickText('[data-action="ai-day-apply"]', '采用为今日计划');
  await waitFor('return document.querySelector("main").innerText.includes("今天已跳过的固定动作")', '跳过固定动作区域');
  const daily = await evaluate(`return JSON.parse(localStorage.getItem('rainlift.web.v2')).plans[0].daily`);
  log('daily.ids：' + daily.ids.length);
  log('daily.skipFixed：' + daily.skipFixed.length);
  log('固定动作仍在计划中：' + await evaluate(`return JSON.parse(localStorage.getItem('rainlift.web.v2')).plans[0].exercises.filter(e=>!e.optional).length`));
  log('页面含恢复全部按钮：' + await evaluate('return document.querySelector("main").innerText.includes("恢复全部固定动作")'));
  await shot('03-applied-day');

  log('\n[5] 开始训练只带库推荐动作');
  await clickText('[data-action="start"]', '开始训练');
  await waitFor('return document.querySelector("main").innerText.includes("训练")', '训练页');
  const active = await evaluate(`return JSON.parse(localStorage.getItem('rainlift.web.v2')).active.movements.map(m=>m.exercise.name)`);
  log('本次动作：' + active.join('、'));
  log('不含固定动作：' + !active.some(name => name === '器械卧推' || name === '器械上胸'));
  await shot('04-training');

  log('\n[6] 控制台与布局');
  log('假 AI 请求总数：' + await evaluate('return window.__aiCalls'));
  log('Runtime 异常事件：' + events.filter(method => method === 'Runtime.exceptionThrown').length);
  log('横向溢出：' + await evaluate('return document.documentElement.scrollWidth>window.innerWidth'));
} catch (error) {
  qaFailed = true;
  log('!! 核验中断：' + (error?.message ?? error));
  log('运行时异常：' + (errors.join(' || ') || '(none)'));
  log('最后一次页面文本：' + await evaluate('return document.querySelector("main")?.innerText.replace(/\\n+/g," | ")').catch(() => '(读不到)'));
} finally {
  writeFileSync(fileURLToPath(new URL('./browser.txt', import.meta.url)), lines.join('\n') + '\n');
  chrome.kill('SIGKILL');
  server.kill('SIGKILL');
  process.exitCode = qaFailed ? 1 : 0;
}
