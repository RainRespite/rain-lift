import {mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initial,exercise,start,record,finish} from '../../dist/data.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9348;
const PAGE = 'http://127.0.0.1:8771/dist/index.html';
const PROFILE = '/tmp/rainlift-chrome-1130-v225';
const OUT = fileURLToPath(new URL('./browser/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const training = initial();
const plan = training.plans[0];
plan.exercises = [{...exercise('卧推', 40), group: '胸', progression: {enabled: true, minReps: 8, maxReps: 12}}];
const past = Date.now() - 86400000;
start(training, plan.id);
for (let i = 0; i < 3; i++) record(training, training.active.movements[0].id, 12, 40, false, past + i * 1000, {schemaVersion: 1, mode: 'external', unit: 'kg'});
finish(training);
training.history[0].started = past;
training.history[0].ended = past + 60000;
for (const set of training.history[0].movements[0].sets) set.date = past + 1000;
const seed = {
  'rainlift.web.v2': JSON.stringify(training),
  'rainlift.ai.settings.v1': JSON.stringify({apiKey: 'sk-local-browser-test', model: 'qwen-flash', consentAt: new Date().toISOString(), dayConsentAt: new Date().toISOString()}),
  'rainlift.ai.chat.v1': '[]'
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const lines = [];
const log = (...parts) => { const line = parts.join(' '); lines.push(line); console.log(line); };

rmSync(PROFILE, { recursive: true, force: true });
const server = spawn('python3', ['-m', 'http.server', '8771', '--bind', '127.0.0.1', '--directory', ROOT], { cwd: ROOT, stdio: 'ignore' });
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
  log('screenshot → qa/v2.2.5/browser/' + name + '.png');
}
const mainText = () => evaluate('return document.querySelector("main").innerText.replace(/\\n+/g," | ");');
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
    } else if (message.method) events.push(message.method);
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
      if(user.includes('<plan>')){
        const db=JSON.parse(localStorage.getItem('rainlift.web.v2'));
        const id=db.plans[0].exercises[0].id;
        content=JSON.stringify({summary:'证据推荐',exercises:[{id,sets:9,reps:[6,7,8],weight:80,why:'冲一把'}]});
      }
      const sse='data: '+JSON.stringify({choices:[{delta:{content}}]})+'\\n\\ndata: [DONE]\\n\\n';
      return Promise.resolve(new Response(sse,{status:200,headers:{'content-type':'text/event-stream'}}));
    };
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: PAGE });
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await sleep(400);

  log('== Rain Lift v2.2.5 界面核验（iPhone 390×844 视口，' + await evaluate('return navigator.userAgent') + ' headless）==');
  log('入口：' + PAGE + '（直接服务仓库根目录；预置一条 40kg×12/12/12 历史与假 AI 响应）');

  log('\n[1] 历史页只保留按训练分组');
  await clickText('[data-action="nav"][data-view="history"]', '历史');
  await waitFor('return document.querySelector("main").innerText.includes("训练历史")', '训练历史');
  log('包含“按动作”：' + await evaluate('return document.querySelector("main").innerText.includes("按动作")'));
  log('包含“按训练”：' + await evaluate('return document.querySelector("main").innerText.includes("按训练")'));
  log('默认显示训练卡片：' + await evaluate('return !!document.querySelector(".history-session")'));
  await shot('01-history');

  log('\n[2] AI 对话：新提问替换上一问一答，可删除');
  await clickText('[data-action="nav"][data-view="ai"]', 'AI');
  await waitFor('return !!document.querySelector("#ai-question")', 'AI 提问框');
  log('发送字数提示：' + await evaluate('return document.querySelector("main").innerText.match(/本次发送约 \\d+ 字[^\\n]*/)?.[0] ?? "(none)"'));
  await evaluate(`document.querySelector('#ai-question').value='第一个问题';return true;`);
  await clickText('[data-action="ai-send"]', '发送问题');
  await waitFor('return document.querySelector("main").innerText.includes("简短回答")', '第一轮回答');
  await evaluate(`document.querySelector('#ai-question').value='第二个问题';return true;`);
  await clickText('[data-action="ai-send"]', '发送问题');
  await waitFor('return document.querySelector("main").innerText.includes("简短回答")', '第二轮回答');
  const chat = await evaluate(`return JSON.parse(localStorage.getItem('rainlift.ai.chat.v1')||'[]').map(item=>item.content)`);
  log('对话条数：' + chat.length);
  log('仅保留第二轮：' + (chat.length === 2 && chat[0] === '第二个问题' && !chat.join(' ').includes('第一个问题')));
  const bodies = await evaluate('return window.__aiBodies');
  log('对话请求数：' + bodies.filter(body => JSON.stringify(body).includes('第二个问题') || JSON.stringify(body).includes('第一个问题')).length);
  log('系统提示含 200 字：' + bodies.every(body => JSON.stringify(body).includes('200 字')));
  log('对话 max_tokens：' + bodies.filter(body => !JSON.stringify(body).includes('<plan>')).map(body => body.max_tokens).join(','));
  const chatBody = bodies[0] ?? {};
  const chatText = (chatBody.messages ?? []).map(message => message.content ?? '').join('\n');
  log('对话请求总字符：' + JSON.stringify(chatBody).length);
  log('对话载荷含训练简报：' + chatText.includes('训练数据'));
  log('对话载荷含计划动作：' + chatText.includes('拉 · 背部与二头 · 卧推'));
  log('对话载荷含组次：' + chatText.includes('3组：40kg×12/12/12'));
  log('对话载荷含完整报告标记：' + chatText.includes('第二部分：关键动作表现'));
  log('对话载荷含免责废话：' + (chatText.includes('只依据本简报') || chatText.includes('建议不修改计划') || chatText.includes('未列出的历史')));
  await shot('02-chat-pruned');
  await clickText('[data-action="ai-msg-delete"]', '删除这一问一答');
  log('删除后对话条数：' + await evaluate(`return JSON.parse(localStorage.getItem('rainlift.ai.chat.v1')||'[]').length`));

  log('\n[3] 今日推荐使用历史证据与训练科学规则，并把离谱数值拉回');
  await clickText('[data-action="nav"][data-view="today"]', '训练');
  await clickText('[data-action="day-open"]', '今日训练');
  await waitFor('return document.querySelector("main").innerText.includes("AI 今日推荐")', '今日推荐卡片');
  await clickText('[data-action="ai-day-generate"]', 'AI 生成今日推荐');
  await waitFor('return document.querySelector("main").innerText.includes("证据推荐")', '推荐生成');
  const draft = await evaluate(`return JSON.parse(localStorage.getItem('rainlift.ai.day.v1'))`);
  const row = draft.exercises[0];
  log('推荐摘要：' + draft.summary);
  log('组数：' + row.sets + '（证据应为 3）');
  log('重量：' + row.weight + '（证据 40×12，上限 42.5）');
  const dayBodies = await evaluate('return window.__aiBodies');
  const dayBody = dayBodies.find(body => JSON.stringify(body).includes('<plan>')) ?? {};
  log('请求包含 evidence：' + JSON.stringify(dayBody).includes('<evidence>'));
  log('请求包含 suggest：' + JSON.stringify(dayBody).includes('suggest'));
  log('请求包含 rules：' + JSON.stringify(dayBody).includes('<rules>'));
  log('规则含周容量：' + JSON.stringify(dayBody).includes('weeklySets'));
  log('系统提示含 10–20 组：' + JSON.stringify(dayBody).includes('10–20 组'));
  log('推荐请求总字符：' + JSON.stringify(dayBody).length);
  log('推荐载荷含频率背景：' + JSON.stringify(dayBody).includes('训练频率'));
  log('页面显示推荐：' + await evaluate('return document.querySelector("main").innerText.includes("42.5")'));
  log('依据卡片存在：' + await evaluate('return document.querySelector("main").innerText.includes("推荐依据（训练科学）")'));
  log('周容量文本：' + await evaluate('return document.querySelector("main").innerText.match(/近 7 天：[^\\n]*/)?.[0] ?? "(none)"'));
  log('恢复文本：' + await evaluate('return document.querySelector("main").innerText.match(/恢复：[^\\n]*/)?.[0] ?? "(none)"'));
  await shot('03-day-science');

  log('\n[4] 控制台与请求');
  log('假 AI 请求总数：' + await evaluate('return window.__aiCalls'));
  log('Runtime 异常事件：' + events.filter(method => method === 'Runtime.exceptionThrown').length);
  log('横向溢出：' + await evaluate('return document.documentElement.scrollWidth>window.innerWidth'));
  log('当前版本文本：' + await evaluate(`return (()=>{const b=[...document.querySelectorAll('[data-action=nav]')].find(x=>x.dataset.view==='settings');if(b)b.click();return document.querySelector('main').innerText.match(/当前版本[^\\n]*/)?.[0]??'(未读取)';})()`));
} catch (error) {
  log('!! 核验中断：' + (error?.message ?? error));
  log('最后一次页面文本：' + await mainText().catch(() => '(读不到)'));
} finally {
  writeFileSync(fileURLToPath(new URL('./browser.txt', import.meta.url)), lines.join('\n') + '\n');
  chrome.kill('SIGKILL');
  server.kill('SIGKILL');
  process.exit(0);
}
