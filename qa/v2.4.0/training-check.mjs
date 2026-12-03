import {mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initial,exercise,putLibraryExercise,start,record,finish,dayKey} from '../../dist/data.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9351;
const PAGE = 'http://127.0.0.1:8773/dist/index.html';
const PROFILE = '/tmp/rainlift-chrome-v240-training';
const OUT = fileURLToPath(new URL('./', import.meta.url));
mkdirSync(OUT, {recursive: true});

const DAY = 86400000, now = Date.now();
const training = initial(), plan = training.plans[0];
plan.name = '胸';
const bench = exercise('器械卧推', 50), row = exercise('坐姿划船', 40), fly = exercise('哑铃飞鸟', 10);
bench.group = '胸'; row.group = '胸'; fly.group = '肩';
bench.step = 2.5; row.step = 2.5; fly.step = 2.5;
plan.exercises = [bench, row];
putLibraryExercise(training, fly);
plan.daily = {date: dayKey(now), ids: [fly.id]};
for (let session = 0; session < 2; session++) {
  start(training, plan.id);
  const movement = training.active.movements.find(item => item.exercise.id === bench.id);
  record(training, movement.id, 5, 100, false, now - (session + 1) * DAY, {schemaVersion: 1, mode: 'external', unit: 'kg'});
  record(training, movement.id, 8, 80, false, now - (session + 1) * DAY + 1000, {schemaVersion: 1, mode: 'external', unit: 'kg'});
  finish(training);
  const history = training.history[0];
  history.started = now - (session + 1) * DAY;
  history.ended = history.started + 3600000;
  for (const item of history.movements) for (const set of item.sets) set.date = history.started + 1000;
}
training.plans = [plan];
const seed = {
  'rainlift.web.v2': JSON.stringify(training),
  'rainlift.ai.settings.v1': JSON.stringify({apiKey: 'sk-local-browser-test', model: 'qwen-flash', consentAt: new Date().toISOString(), dayConsentAt: null, goal: 'hypertrophy'}),
  'rainlift.ai.chat.v1': '[]'
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const lines = [];
const log = (...parts) => { const line = parts.join(' '); lines.push(line); console.log(line); };
rmSync(PROFILE, {recursive: true, force: true});
const server = spawn('python3', ['-m', 'http.server', '8773', '--bind', '127.0.0.1', '--directory', ROOT], {cwd: ROOT, stdio: 'ignore'});
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'], {stdio: 'ignore'});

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
let ws, nextId = 1;
const pending = new Map(), events = [], errors = [];
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({id, method, params}));
  return new Promise((resolve, reject) => pending.set(id, {resolve, reject}));
}
async function evaluate(body) {
  const result = await send('Runtime.evaluate', {expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true});
  if (result.exceptionDetails) throw new Error('page error: ' + JSON.stringify(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text));
  return result.result.value;
}
async function shot(name) {
  const result = await send('Page.captureScreenshot', {format: 'png'});
  writeFileSync(OUT + name + '.png', Buffer.from(result.data, 'base64'));
  log('screenshot → qa/v2.4.0/' + name + '.png');
}
async function clickText(selector, label) {
  const found = await evaluate(`
    const el=[...document.querySelectorAll('${selector}')].find(node=>node.textContent.replace(/\\s+/g,' ').trim().includes('${label}'));
    if(!el)return false;el.click();return true;`);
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
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params?.exceptionDetails?.exception?.description ?? message.params?.exceptionDetails?.text ?? 'unknown');
    }
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {source: `
    const seed=${JSON.stringify(seed)};
    if(!localStorage.getItem('rainlift.__seeded')){for(const [key,value] of Object.entries(seed))localStorage.setItem(key,value);localStorage.setItem('rainlift.__seeded','1');}
    window.__aiCalls=0;window.__aiBodies=[];
    const original=window.fetch;
    window.fetch=(url,options)=>{
      const target=String(url?.url??url);
      if(!target.includes('dashscope'))return original(url,options);
      window.__aiCalls++;
      let body={};try{body=JSON.parse(options?.body??'{}');}catch{}
      window.__aiBodies.push(body);
      const user=(body.messages??[]).map(message=>message.content??'').join('\\n');
      let content='简短回答。';
      if(user.includes('<data>')){
        const match=user.match(/<data>\\n([\\s\\S]*?)\\n<\\/data>/);
        let data={exercises:[]};try{data=match?JSON.parse(match[1]):data;}catch{}
        if(window.__aiCalls===1){
          content='{"summary":"截断","exercises":[{"id":"'+((data.exercises??[])[0]?.id??'x')+'","sets":[';
        }else{
          content=JSON.stringify({summary:'逐组计划',planWhy:'容量与恢复平衡',exercises:(data.exercises??[]).map(item=>({
            id:item.id,trend:item.id===data.exercises[0]?.id?'progressing':'stable',
            sets:[{index:1,type:'working',weight:item.id===data.exercises[0]?.id?100:999,reps:item.repRange?.[0]??8,rest:150,note:'RIR2'},{index:2,type:'working',weight:item.id===data.exercises[0]?.id?80:999,reps:item.repRange?.[0]??8,rest:150}],
            why:'最近 100kg×5 [数据]',evidence:[{ref:'ACSM2009',tag:'文献',claim:'负荷提高 2–10%'}],next:'全部达标再加一个步进'}))});
        }
      }
      const sse='data: '+JSON.stringify({choices:[{delta:{content}}]})+'\\n\\ndata: [DONE]\\n\\n';
      return Promise.resolve(new Response(sse,{status:200,headers:{'content-type':'text/event-stream'}}));
    };
  `});
  await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
  await send('Page.navigate', {url: PAGE});
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await sleep(400);
  log('== Rain Lift v2.4.0 训练页/同意/截断核验（headless Chrome，iPhone 390×844 视口）==');
  log('合成数据：胸 2 个固定动作（含金字塔历史）、肩 1 个无历史动作；不是 iPhone 真机');

  log('\n[1] 首次同意弹窗');
  await clickText('[data-action="nav"][data-view="today"]', '训练');
  await clickText('[data-action="day-open"]', '今日训练');
  await waitFor('return document.querySelector("main").innerText.includes("AI 今日推荐")', '今日推荐卡片');
  await clickText('[data-action="ai-day-generate"]', 'AI 生成今日推荐');
  await waitFor('return !!document.querySelector("#ai-consent-preview")', '同意弹窗');
  const consentText = await evaluate('return document.querySelector("dialog")?.innerText ?? ""');
  log('弹窗含 undefined：' + consentText.includes('undefined'));
  log('弹窗文案为今日推荐数据：' + consentText.includes('今日推荐数据'));
  log('弹窗文案仍写训练简报：' + consentText.includes('训练简报'));
  await shot('04-consent');
  await evaluate('const box=document.querySelector("input[name=consent]");if(box){box.checked=true;box.dispatchEvent(new Event("change",{bubbles:true}));}return true;');
  await clickText('dialog button', '同意并开始');

  log('\n[2] JSON 截断报错路径');
  await waitFor('return document.body.innerText.includes("AI 输出不完整")', '截断报错');
  log('显示截断错误：true');
  await shot('09-truncation');

  log('\n[3] 重新生成并检查护栏/参考文献');
  await clickText('[data-action="ai-day-generate"]', 'AI 生成今日推荐');
  await waitFor('return document.body.innerText.includes("逐组计划")', '逐组推荐生成');
  const draft = await evaluate(`return JSON.parse(localStorage.getItem('rainlift.ai.day.v1'))`);
  const flyRow = draft.exercises.find(row => row.name === '哑铃飞鸟');
  log('无历史动作 trend：' + flyRow.trend);
  log('无历史动作重量：' + flyRow.setPlan[0].weight + '（默认 ' + fly.weight + '，允许 ±1 step）');
  log('无历史动作 guardNotes：' + (flyRow.guardNotes ?? []).join('；'));
  log('卡片显示参考文献：' + await evaluate('return document.querySelector("main").innerText.includes("参考文献")'));
  log('卡片显示 ACSM2009：' + await evaluate('return document.querySelector("main").innerText.includes("ACSM2009")'));
  await shot('05-plan-draft');
  await clickText('[data-action="ai-day-apply"]', '采用为今日计划');
  await waitFor('return document.querySelector("main").innerText.includes("今天已跳过的固定动作") || document.querySelector("main").innerText.includes("今日已选")', '采用完成');

  log('\n[4] 训练页逐组推荐与打勾/下一组');
  await clickText('[data-action="start"]', '开始训练');
  await sleep(500);
  log('开始训练提示：' + await evaluate('return document.querySelector("#toast")?.innerText ?? ""'));
  await waitFor('return !!document.querySelector(".record-card")', '训练页记录卡');
  await waitFor('return document.body.innerText.includes("今日推荐")', '训练页今日推荐');
  const trainingText = await evaluate('return document.querySelector("main").innerText');
  log('显示逐组行：' + trainingText.includes('组1 100 kg×'));
  log('显示 RIR/休息：' + (trainingText.includes('RIR2') && trainingText.includes('休息150s')));
  await shot('04-training-setplan');
  await clickText('[data-action="record"]', '次 · 完成');
  await waitFor('return document.querySelector("main").innerText.includes("✓")', '第一组打勾');
  const recordedText = await evaluate('return document.querySelector("main").innerText');
  log('第一组打勾：' + recordedText.includes('✓'));
  log('下一组高亮：' + recordedText.includes('下一组'));
  await shot('06-training-recorded');

  log('\n[5] 仅汇总的推荐');
  await evaluate(`const db=JSON.parse(localStorage.getItem('rainlift.web.v2'));const plan=db.plans[0];const row=plan.exercises[0];plan.daily.date=(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');})();plan.daily.overrides[row.id]={target:3,reps:[8,10,12],weight:50,rest:120};localStorage.setItem('rainlift.web.v2',JSON.stringify(db));return true;`);
  await send('Page.navigate', {url: PAGE});
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await waitFor('return !!document.querySelector(".record-card")', '汇总推荐记录卡');
  const summaryText = await evaluate('return document.querySelector("main").innerText');
  log('显示汇总行：' + /3 组 · 50 kg · 8\/10\/12 次 · 休息 120 秒/.test(summaryText));
  await shot('07-training-summary');

  log('\n[6] 次日不再显示');
  await evaluate(`const db=JSON.parse(localStorage.getItem('rainlift.web.v2'));const d=new Date(Date.now()-86400000);db.plans[0].daily.date=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');localStorage.setItem('rainlift.web.v2',JSON.stringify(db));return true;`);
  await send('Page.navigate', {url: PAGE});
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await sleep(500);
  const nextDayText = await evaluate('return document.querySelector("main")?.innerText ?? ""');
  log('次日训练页不显示今日推荐：' + !nextDayText.includes('今日推荐'));
  await shot('08-next-day');

  log('\n[7] 控制台与布局');
  log('假 AI 请求总数：' + await evaluate('return window.__aiCalls'));
  log('Runtime 异常事件：' + events.filter(method => method === 'Runtime.exceptionThrown').length);
  log('横向溢出：' + await evaluate('return document.documentElement.scrollWidth>window.innerWidth'));
} catch (error) {
  log('!! 核验中断：' + (error?.message ?? error));
  log('运行时异常：' + (errors.join(' || ') || '(none)'));
  log('最后一次页面文本：' + await evaluate('return document.querySelector("main")?.innerText.replace(/\\n+/g," | ")').catch(() => '(读不到)'));
} finally {
  writeFileSync(fileURLToPath(new URL('./training.txt', import.meta.url)), lines.join('\n') + '\n');
  chrome.kill('SIGKILL');
  server.kill('SIGKILL');
  process.exit(0);
}
