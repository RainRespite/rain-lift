import {mkdirSync, writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9343;
const PAGE = 'http://127.0.0.1:8766/index.html';
const PROFILE = '/tmp/rainlift-chrome-1130-sync';
const OUT = fileURLToPath(new URL('./browser/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const lines = [];
const log = (...parts) => { const line = parts.join(' '); lines.push(line); console.log(line); };

const server = spawn('python3', ['-m', 'http.server', '8766', '--bind', '127.0.0.1', '--directory', 'dist'], { cwd: ROOT, stdio: 'ignore' });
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
  log('screenshot → qa/v2.2.0/browser/' + name + '.png');
}
const mainText = () => evaluate('return document.querySelector("main").innerText.replace(/\\n+/g," | ");');
const modalText = () => evaluate('return (document.querySelector("#modal")?.innerText ?? "").replace(/\\n+/g," | ");');
const toastText = () => evaluate('return document.querySelector("#toast").textContent;');
async function clickText(selector, label) {
  const found = await evaluate(`
    const el=[...document.querySelectorAll('${selector}')].find(node=>node.textContent.replace(/\\s+/g,' ').trim().includes('${label}'));
    if(!el) return false; el.click(); return true;`);
  if (!found) throw new Error('找不到按钮：' + label);
  await sleep(320);
  log(`点击「${label}」`);
}
async function waitFor(check, label, ms = 6000) {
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
    window.__syncCalls=0;
    window.__syncURLs=[];
    const envelope={format:'rainlift-health',version:1,timeZone:'Asia/Shanghai',exportedAt:new Date().toISOString(),records:[{
      id:'browser-sync-step',type:'steps',source:{name:'浏览器合成 iPhone'},
      start:'2026-11-30T07:00:00+08:00',end:'2026-11-30T07:30:00+08:00',unit:'count',value:321,aggregation:'sample'
    }]};
    const original=window.fetch;
    window.fetch=(url,options)=>{
      const target=String(url?.url??url);
      if(!target.startsWith('https://sync.test'))return original(url,options);
      window.__syncCalls++;
      window.__syncURLs.push(target);
      return Promise.resolve(new Response(JSON.stringify({storedAt:'2026-11-30T08:00:00.000Z',payload:envelope}),{status:200,headers:{'content-type':'application/json'}}));
    };
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: PAGE });
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await sleep(400);

  log('== Rain Lift v2.2.0 健康自动同步浏览器核验（iPhone 390×844 视口，' + await evaluate('return navigator.userAgent') + ' headless）==');
  log('入口：' + PAGE + '（直接服务 dist/，全新临时 profile；sync.test 请求由页面内假响应拦截）');

  await clickText('[data-action="nav"][data-view="settings"]', '设置');
  await waitFor('return document.querySelector("main").innerText.includes("当前版本：2.2.0")', '设置页版本');
  log('\n[1] 设置页版本与健康入口');
  log('当前版本：' + await evaluate('return document.querySelector("main").innerText.match(/当前版本[^\\n]*/)?.[0]'));
  log('健康入口存在：' + await evaluate('return !!document.querySelector("[data-action=health-open]")'));

  await clickText('[data-action="health-open"]', '打开健康与 AI');
  await waitFor('return document.querySelector("main").innerText.includes("自动同步（可选）")', '自动同步卡片');
  log('\n[2] 未配置：显示地址/令牌输入，且没有网络请求');
  log('卡片标题：自动同步（可选）');
  log('地址输入存在：' + await evaluate('return !!document.querySelector("#health-sync-endpoint")'));
  log('令牌输入类型：' + await evaluate('return document.querySelector("#health-sync-token")?.type'));
  log('同步请求计数：' + await evaluate('return window.__syncCalls'));
  log('同步配置键：' + await evaluate('return Object.keys(localStorage).filter(k=>k.startsWith("rainlift.health.sync")).join(",") || "(none)"'));
  await shot('01-health-unconfigured');

  log('\n[3] 无效地址/令牌在本地被拒绝，不发起请求、不写配置');
  await evaluate(`document.querySelector('#health-sync-endpoint').value='http://insecure.test';document.querySelector('#health-sync-token').value='short';return true;`);
  await clickText('[data-action="health-sync-save"]', '保存并测试连接');
  await sleep(300);
  log('toast：' + await toastText());
  log('同步请求计数：' + await evaluate('return window.__syncCalls'));
  log('同步配置键：' + await evaluate('return Object.keys(localStorage).filter(k=>k.startsWith("rainlift.health.sync")).join(",") || "(none)"'));

  log('\n[4] 配置有效地址后自动拉取：先预览，确认后才写入本机');
  await evaluate(`
    localStorage.setItem('rainlift.health.sync.v1',JSON.stringify({endpoint:'https://sync.test',token:'0123456789abcdef0123456789abcdef',autoImport:false,lastSyncAt:null,lastStoredAt:null,lastError:null}));
    return true;`);
  await send('Page.reload');
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await clickText('[data-action="nav"][data-view="settings"]', '设置');
  await clickText('[data-action="health-open"]', '打开健康与 AI');
  await waitFor('return document.querySelector("#modal")?.open===true', '同步预览弹窗');
  log('同步请求计数：' + await evaluate('return window.__syncCalls'));
  log('请求地址：' + await evaluate('return window.__syncURLs.join(",")'));
  log('弹窗文本：' + (await modalText()).slice(0, 260));
  log('确认前本机健康记录：' + await evaluate('return localStorage.getItem("rainlift.health.v1")===null?"(none)":JSON.parse(localStorage.getItem("rainlift.health.v1")).records.length'));
  await shot('02-sync-preview');
  await evaluate(`document.querySelector('#modal [data-modal="confirm"]').click();return true;`);
  await sleep(400);
  log('确认后本机健康记录：' + await evaluate('return JSON.parse(localStorage.getItem("rainlift.health.v1")).records.length'));
  log('上一次同步时间已保存：' + await evaluate('return !!JSON.parse(localStorage.getItem("rainlift.health.sync.v1")).lastSyncAt'));
  log('toast：' + await toastText());

  log('\n[5] 开启自动导入后，再次打开健康页直接合并、不弹窗');
  await clickText('[data-action="health-sync-auto"]', '开启自动导入');
  log('自动导入状态文本：' + await evaluate('return document.querySelector("main").innerText.match(/自动导入[^\\n]*/)?.[0]'));
  await evaluate(`
    const config=JSON.parse(localStorage.getItem('rainlift.health.sync.v1'));
    config.lastSyncAt=null; localStorage.setItem('rainlift.health.sync.v1',JSON.stringify(config)); return true;`);
  await send('Page.reload');
  for (let i = 0; i < 100 && (await evaluate('return document.querySelectorAll(".bottom button").length')) < 5; i++) await sleep(200);
  await clickText('[data-action="nav"][data-view="settings"]', '设置');
  await clickText('[data-action="health-open"]', '打开健康与 AI');
  await waitFor('return document.querySelector("#toast").textContent.includes("自动同步已导入")', '自动导入提示');
  log('弹窗打开：' + await evaluate('return document.querySelector("#modal")?.open===true'));
  log('同步请求计数：' + await evaluate('return window.__syncCalls'));
  log('toast：' + await toastText());
  log('本机健康记录（应仍为 1 条，重复被跳过）：' + await evaluate('return JSON.parse(localStorage.getItem("rainlift.health.v1")).records.length'));
  await shot('03-auto-import');

  log('\n[6] 断开只删除同步配置，健康记录保留');
  await clickText('[data-action="health-sync-clear"]', '断开自动同步');
  await evaluate(`document.querySelector('#modal [data-modal="confirm"]').click();return true;`);
  await sleep(300);
  log('toast：' + await toastText());
  log('同步配置键：' + await evaluate('return Object.keys(localStorage).filter(k=>k.startsWith("rainlift.health.sync")).join(",") || "(none)"'));
  log('本机健康记录仍为：' + await evaluate('return JSON.parse(localStorage.getItem("rainlift.health.v1")).records.length'));
  log('设置卡片回到未配置：' + await evaluate('return document.querySelector("main").innerText.includes("保存并测试连接")'));
  await shot('04-health-disconnected');

  log('\n[7] 控制台与请求汇总');
  log('sync.test 请求总数：' + await evaluate('return window.__syncCalls'));
  log('Runtime 异常事件：' + events.filter(method => method === 'Runtime.exceptionThrown').length);
  log('在线状态：' + await evaluate('return navigator.onLine'));
  log('横向溢出：' + await evaluate('return document.documentElement.scrollWidth>window.innerWidth'));
} catch (error) {
  log('!! 核验中断：' + (error?.message ?? error));
  log('最后一次页面文本：' + await mainText().catch(() => '(读不到)'));
} finally {
  writeFileSync(fileURLToPath(new URL('./browser.txt', import.meta.url)), lines.join('\n') + '\n');
  chrome.kill('SIGKILL');
  server.kill('SIGKILL');
  process.exit(0);
}
