import {mkdirSync, writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9342;
const PAGE = 'http://127.0.0.1:8765/index.html';
const PROFILE = '/tmp/rainlift-chrome-1120-run';
const OUT = fileURLToPath(new URL('./browser/', import.meta.url));
mkdirSync(OUT, {recursive: true});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const lines = [];
const log = (...parts) => { const s = parts.join(' '); lines.push(s); console.log(s); };
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'], {stdio: 'ignore'});

async function target() {
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('Chrome DevTools endpoint never came up');
}

let ws, nextId = 1;
const pending = new Map();
const events = [];
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({id, method, params}));
  return new Promise((resolve, reject) => pending.set(id, {resolve, reject}));
}
async function evaluate(fnBody) {
  const r = await send('Runtime.evaluate', {expression: `(async()=>{${fnBody}})()`, awaitPromise: true, returnByValue: true});
  if (r.exceptionDetails) throw new Error('page error: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', {format: 'png'});
  writeFileSync(OUT + name + '.png', Buffer.from(r.data, 'base64'));
  log('screenshot → qa/v2.1.0/browser/' + name + '.png');
}
const mainText = () => evaluate('return document.querySelector("main").innerText.replace(/\\n+/g," | ");');
async function clickText(selector, label) {
  const found = await evaluate(`
    const el=[...document.querySelectorAll('${selector}')].find(b=>b.textContent.replace(/\\s+/g,' ').trim().includes('${label}'));
    if(!el) return false; el.click(); return true;`);
  if (!found) throw new Error('找不到按钮：' + label);
  await sleep(220);
  log(`点击「${label}」`);
}
async function waitForText(needle, ms = 5000) {
  for (let i = 0; i * 200 < ms; i++) {
    if ((await mainText()).includes(needle)) return true;
    await sleep(200);
  }
  throw new Error('页面没有出现文本：' + needle);
}

try {
  const t = await target();
  ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method) events.push(m.method);
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {source: `
    window.__dashscopeCalls=0;
    window.__aiBodies=[];
    const __origFetch=window.fetch;
    window.fetch=(url,options)=>{
      const target=String(url?.url??url);
      if(!target.includes('dashscope'))return __origFetch(url,options);
      try{
        window.__dashscopeCalls++;
        const body=JSON.parse(options?.body??'{}');
        window.__aiBodies.push(body);
        const text=(body.messages??[]).map(message=>message.content??'').join('\\n');
        const match=text.match(/<plan>\\n([\\s\\S]*?)\\n<\\/plan>/);
        let content='假响应·分析完成';
        if(match){
          const plan=JSON.parse(match[1]),fixed=plan.fixed?.[0],optional=plan.optional?.[0],exercises=[];
          if(fixed)exercises.push({id:fixed.id,sets:4,reps:[6,7,8],weight:45,why:'假响应·加一点'});
          if(optional)exercises.push({id:optional.id,sets:2,reps:[10,11,12],weight:12,why:'假响应·收尾'});
          content=JSON.stringify({summary:'假响应·今天这样练',exercises});
        }
        const sse='data: '+JSON.stringify({choices:[{delta:{content}}]})+'\\n\\ndata: [DONE]\\n\\n';
        return Promise.resolve(new Response(sse,{status:200,headers:{'content-type':'text/event-stream'}}));
      }catch{return __origFetch(url,options);}
    };
  `});
  await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
  await send('Page.navigate', {url: PAGE});
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await sleep(400);

  log('== Rain Lift v2.1.0 AI 浏览器核验（iPhone 390×844 视口，' + await evaluate('return navigator.userAgent') + ' headless）==');
  log('入口：' + PAGE + '（直接服务 dist/，全新临时 profile，无已有 Key）');

  log('\n[1] 底栏 5 个标签，AI 是新增入口');
  await waitForText('今天练什么？');
  log('标签：' + await evaluate(`return [...document.querySelectorAll('.bottom button')].map(b=>b.textContent.trim()).join(' / ')`));
  log('标签数：' + await evaluate('return document.querySelectorAll(".bottom button").length'));
  log('无横向溢出：' + await evaluate('return document.documentElement.scrollWidth<=window.innerWidth'));
  await shot('01-home-nav');

  log('\n[2] 未配置状态：只显示连接卡片，没有分析按钮，也没有请求百炼');
  await clickText('[data-action="nav"][data-view="ai"]', 'AI');
  await waitForText('AI 助手');
  log('页面文本：' + (await mainText()).slice(0, 420));
  log('连接卡片存在：' + await evaluate('return !!document.querySelector("#ai-key")'));
  log('分析按钮数量：' + await evaluate('return document.querySelectorAll("[data-action=ai-analyze]").length'));
  log('百炼请求计数：' + await evaluate('return window.__dashscopeCalls'));
  await shot('02-ai-setup');

  log('\n[3] 保存假 Key 后显示掩码、显示分析按钮，Key 不进入可见文本');
  await evaluate(`const i=document.querySelector('#ai-key'); i.value='sk-local-test-123456'; i.dispatchEvent(new Event('input',{bubbles:true})); return true;`);
  await clickText('[data-action="ai-save"]', '保存到本机');
  await sleep(400);
  log('toast：' + await evaluate('return document.querySelector("#toast").textContent'));
  log('显示掩码：' + await evaluate('return document.querySelector("main").innerText.includes("sk-…3456")'));
  log('页面出现完整 Key：' + await evaluate('return document.querySelector("main").innerText.includes("sk-local-test-123456")'));
  log('分析按钮：' + await evaluate('return document.querySelectorAll("[data-action=ai-analyze]").length'));
  log('存储键：' + await evaluate(`return Object.keys(localStorage).filter(k=>k.startsWith('rainlift.ai')).join(',')`));
  log('报告字数提示：' + await evaluate('return document.querySelector("main").innerText.match(/当前精简报告约 \\d+ 字[^\\n]*/)?.[0] ?? "(none)"'));
  await shot('03-ai-configured');

  log('\n[4] 首次分析必须先同意：弹窗预览报告，取消后不发送');
  await clickText('[data-action="ai-analyze"]', '生成解读');
  log('弹窗标题：' + await evaluate('return document.querySelector("#modal h2")?.textContent'));
  log('预览含报告：' + await evaluate('return document.querySelector("#modal textarea")?.value.includes("第一部分：训练概况")'));
  log('预览含同意勾选：' + await evaluate('return !!document.querySelector("#modal [name=consent]")'));
  log('同意按钮：' + await evaluate('return document.querySelector("#modal footer button")?.textContent'));
  log('百炼请求计数（同意前）：' + await evaluate('return window.__dashscopeCalls'));
  await shot('04-consent');
  await clickText('#modal [data-modal="cancel"]', '取消');
  log('取消后请求计数：' + await evaluate('return window.__dashscopeCalls'));
  log('取消后仍无对话存储：' + await evaluate(`return localStorage.getItem('rainlift.ai.chat.v1')===null`));

  log('\n[5] 生成今日推荐（假响应），调整组次/重量后采用');
  await clickText('[data-action="nav"][data-view="today"]','训练');
  await waitForText('今天练什么？');
  await evaluate(`document.querySelector('[data-action="plan-edit"]').click(); return true;`);
  await sleep(300);
  await evaluate(`const f=document.querySelector('#modal form'); if(f)f.requestSubmit(); return true;`);
  await sleep(500);
  await evaluate(`
    const key=['rainlift.web.v2','rainlift.web.v1'].find(k=>localStorage.getItem(k));
    const data=JSON.parse(localStorage.getItem(key));
    data.plans[0].exercises[2].optional=true;
    localStorage.setItem(key,JSON.stringify(data));
    const settings=JSON.parse(localStorage.getItem('rainlift.ai.settings.v1'));
    settings.consentAt=new Date().toISOString();settings.dayConsentAt=new Date().toISOString();
    localStorage.setItem('rainlift.ai.settings.v1',JSON.stringify(settings));
    location.reload();
    return true;`);
  for(let i=0;i<100&&(await evaluate('return document.querySelectorAll(".bottom button").length'))<5;i++)await sleep(200);
  await sleep(400);
  await clickText('[data-action="day-open"]','今日训练');
  await waitForText('AI 今日推荐');
  log('生成按钮：' + await evaluate('return !!document.querySelector("[data-action=ai-day-generate]")'));
  await clickText('[data-action="ai-day-generate"]','AI 生成今日推荐');
  await waitForText('假响应·今天这样练');
  log('推荐摘要：' + await evaluate('return document.querySelector(".ai-day-card .muted")?.textContent'));
  log('假请求次数：' + await evaluate('return window.__dashscopeCalls'));
  log('请求含计划：' + await evaluate(`return JSON.stringify(window.__aiBodies.at(-1)?.messages??[]).includes('<plan>')`));
  log('推荐行：' + await evaluate(`return [...document.querySelectorAll('.ai-day-row')].map(row=>row.innerText.replace(/\\n+/g,' / ')).join(' || ')`));
  await shot('05-day-recommendation');
  await evaluate(`
    document.querySelector('[data-action="ai-day-edit"]').click();
    const f=document.querySelector('#modal form');
    const set=(n,v)=>{const input=f.querySelector('[name="'+n+'"]');input.value=v;};
    set('sets','5');set('weight','50');set('r0','5');set('r1','6');set('r2','8');
    f.requestSubmit(); return true;`);
  await waitForText('5 组 × 5/6/8 次');
  log('调整后显示 5 组：' + await evaluate('return document.body.innerText.includes("5 组 × 5/6/8 次")'));
  await evaluate(`document.querySelector('[data-action="ai-day-toggle"]').click(); return true;`);
  await sleep(250);
  log('取消一个当日选：' + await evaluate('return !!document.querySelector(".ai-day-row.off")'));
  await clickText('[data-action="ai-day-apply"]','采用为今日计划');
  await waitForText('已应用到今天');
  log('今日调整：' + await evaluate(`
    const key=['rainlift.web.v2','rainlift.web.v1'].find(k=>localStorage.getItem(k));
    const data=JSON.parse(localStorage.getItem(key)),plan=data.plans[0],overrides=plan.daily?.overrides??{};
    return JSON.stringify({ids:plan.daily?.ids,fixed:overrides[plan.exercises[0].id],second:overrides[plan.exercises[1].id],optional:overrides[plan.exercises[2].id]});`));
  log('页面显示今日调整：' + await evaluate('return document.querySelector("main").innerText.includes("今日：5 组")'));
  await shot('06-day-applied');
  await evaluate(`document.querySelector('[data-action="ai-day-clear"]').click(); return true;`);
  await sleep(250);
  log('推荐草稿已清除：' + await evaluate(`return localStorage.getItem('rainlift.ai.day.v1')===null`));
  await evaluate(`document.querySelector('[data-action="day-clear-overrides"]').click(); return true;`);
  await sleep(300);
  log('清除今日调整后 daily：' + await evaluate(`
    const key=['rainlift.web.v2','rainlift.web.v1'].find(k=>localStorage.getItem(k));
    const daily=JSON.parse(localStorage.getItem(key)).plans[0].daily;
    return daily===undefined?'undefined':JSON.stringify(daily);`));

  log('\n[6] 离线时 AI 页禁用生成和发送');
  await send('Network.emulateNetworkConditions', {offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0});
  await sleep(500);
  await clickText('[data-action="nav"][data-view="settings"]', '设置');
  await clickText('[data-action="nav"][data-view="ai"]', 'AI');
  await sleep(300);
  log('离线提示：' + await evaluate('return document.querySelector("main").innerText.includes("AI 需要联网")'));
  log('生成按钮状态：' + await evaluate('return document.querySelector("[data-action=ai-analyze]")?.dataset.action + " disabled=" + document.querySelector("[data-action=ai-analyze]")?.disabled'));
  await shot('07-offline');
  await send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1});

  log('\n[7] 清除 Key 与对话，回到未配置状态');
  await evaluate(`document.querySelector('[data-action="ai-forget"]').click(); return true;`);
  await sleep(250);
  log('确认弹窗：' + await evaluate('return document.querySelector("#modal").innerText.replace(/\\n+/g," | ").slice(0,80)'));
  await clickText('#modal [data-modal="confirm"]', '清除');
  await sleep(300);
  log('AI 存储键：' + await evaluate(`return Object.keys(localStorage).filter(k=>k.startsWith('rainlift.ai')).join(',') || '(none)'`));
  log('回到填写 Key：' + await evaluate('return !!document.querySelector("#ai-key")'));

  log('\n[8] 设置页版本与健康入口');
  await clickText('[data-action="nav"][data-view="settings"]', '设置');
  await sleep(300);
  log('当前版本：' + await evaluate('return document.querySelector("main").innerText.match(/当前版本[^\\n]*/)?.[0]'));
  log('健康卡片含 AI 入口：' + await evaluate('return !!document.querySelector("[data-action=nav][data-view=ai]")'));
  await shot('08-settings');

  log('\n[9] 控制台与请求');
  log('dashscope 请求总数：' + await evaluate('return window.__dashscopeCalls'));
  log('Runtime 异常事件：' + events.filter(m => m === 'Runtime.exceptionThrown').length);
  log('在线状态：' + await evaluate('return navigator.onLine'));
} catch (e) {
  log('!! 核验中断：' + (e?.message ?? e));
  log('最后一次页面文本：' + await mainText().catch(() => '(读不到)'));
} finally {
  writeFileSync(fileURLToPath(new URL('./browser.txt', import.meta.url)), lines.join('\n') + '\n');
  chrome.kill('SIGKILL');
  process.exit(0);
}
