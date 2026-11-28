import {AI_KEY_MAX,AI_MODELS,clearAISettings,maskKey,readAIChat,readAISettings,streamChat,testConnection,writeAIChat,writeAISettings} from './ai-client.js?v=1.12.0';
import {ANALYZE_REQUEST,PLAN_REQUEST,buildReportForAI,compactContext,messagesForAI} from './ai-context.js?v=1.12.0';

// The AI tab is read-only: it never writes training, health, metadata or plans.
// The report is generated locally and only leaves the device after an explicit send.
export function createAIUI({storage,training,trainingError=()=>null,reportInputs,profile=()=>null,esc,showDialog,confirmAction,toast,render,query,navigator}){
 let chat=readAIChat(storage),streaming=null,errorText='',lastRun=null,testing=false;

 const online=()=>navigator.onLine!==false;
 const settings=()=>readAISettings(storage);

 function context(){
  try{
   const inputs=reportInputs();
   if(inputs?.error)throw Error(inputs.error);
   const loadError=trainingError();
   if(loadError)throw Error(loadError);
   return compactContext(buildReportForAI(training(),inputs.health,{metadata:inputs.metadata,profile:profile()}));
  }catch(error){return {error:'无法生成本机报告：'+error.message};}
 }

 function page(){
  const current=settings(),info=current?context():null,offline=!online();
  const model=current?.model??AI_MODELS[0].id;
  const disabled=offline||!!streaming||testing||!!info?.error;
  const count=chat.filter(item=>item.role==='user').length;
  return `<p class="eyebrow">本机报告 · 只读分析</p><h1>AI 助手</h1>
   <p class="muted">用你自己的阿里云百炼 API Key，让千问解读训练报告并回答追问。AI 不会修改任何记录或计划。</p>
   ${offline?'<aside class="warning"><b>AI 需要联网</b><p>离线时训练记录、历史和报告仍然可用；联网后再生成或提问。</p></aside>':''}
   ${connectCard(current,model)}
   ${current?toolbarCard(info,disabled):''}
   ${current?chatCard(disabled,count):''}`;
 }

 function connectCard(current,model){
  const custom=current&&!AI_MODELS.some(item=>item.id===model)?model:'';
  return `<section class="settings-card"><h2>连接百炼</h2>
   <p>${current?`已保存 Key ${esc(maskKey(current.apiKey))}，模型 ${esc(model)}。`:'Key 只保存在这台设备的浏览器里，不进入备份，也不会上传到任何自建服务器。'}</p>
   ${current?'':`<p class="footnote">还没有 API Key？<a class="ai-link" href="https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key" target="_blank" rel="noreferrer">打开百炼 API Key 页面 ↗</a> 登录后创建并复制，明文只显示一次。</p>`}
   <details class="ai-settings" ${current?'':'open'}><summary>${current?'修改 Key / 模型':'填写 API Key'}</summary>
    <label>API Key<input id="ai-key" type="password" inputmode="text" autocomplete="off" spellcheck="false" maxlength="${AI_KEY_MAX}" placeholder="${current?'留空则保持已保存的 Key':'sk-...'}" value=""></label>
    <label>模型<select id="ai-model">${AI_MODELS.map(item=>`<option value="${item.id}" ${item.id===model?'selected':''}>${esc(item.label)}</option>`).join('')}</select></label>
    <label>自定义模型名（选填）<input id="ai-model-custom" maxlength="80" placeholder="例如 qwen-plus" value="${esc(custom)}"></label>
    <p class="footnote">北京地域 · <code>dashscope.aliyuncs.com/compatible-mode/v1</code>。Key 与地域必须配套，混用会报 401。</p>
    <button class="primary wide" data-action="ai-save">保存到本机</button>
    <button class="outline wide" data-action="ai-test">测试连接</button>
    ${current?'<button class="danger wide" data-action="ai-forget">清除本机 Key 和对话</button>':''}
   </details>
   <p class="footnote">AI 由你的百炼额度计费；未点击发送时不会产生请求。</p>
  </section>`;
 }

 function toolbarCard(info,disabled){
  if(info?.error)return `<section class="settings-card"><h2>分析</h2><aside class="warning">${esc(info.error)}</aside><p class="footnote">请先在「健康与 AI」里检查训练、健康或动作类型数据，再回来生成。</p></section>`;
  return `<section class="settings-card"><h2>分析</h2>
   <p>当前精简报告约 ${info.charCount} 字${info.truncated?'（超出长度，已截断）':''}。每次生成或追问都会重新发送这份报告。</p>
   <button class="primary wide" data-action="ai-analyze" ${disabled?'disabled':''}>生成解读</button>
   <button class="outline wide" data-action="ai-plan" ${disabled?'disabled':''}>给出下次训练建议</button>
   <button class="outline wide" data-action="ai-preview">查看将发送的内容</button>
   <p class="footnote">只发送报告；训练备注、健康原始记录和你的 Key 不会出现在发送内容里。AI 只读，不会改计划。</p>
  </section>`;
 }

 function chatCard(disabled,count){
  return `<section class="ai-chat-card">
   <div class="row section-heading"><h2>对话 <span class="count">${count}</span></h2>${chat.length?'<button class="text-button" data-action="ai-clear">清空对话</button>':''}</div>
   ${errorText?`<aside class="warning">${esc(errorText)}${lastRun?'<button class="text-button" data-action="ai-retry">重试上一条</button>':''}</aside>`:''}
   <div class="ai-messages" aria-live="polite">${chat.map(bubble).join('')}${streaming?`<article class="ai-message assistant"><span class="ai-role">AI</span><p id="ai-live" class="ai-text">${esc(streaming.text||'正在思考…')}</p><button class="text-button" data-action="ai-stop">停止生成</button></article>`:''}</div>
   ${!chat.length&&!streaming?'<p class="muted">先点「生成解读」，或在下面直接提问。例如：最近一个月哪些动作在进步？</p>':''}
   <label for="ai-question" class="note-label">追问 <span>最多 2000 字</span></label>
   <textarea id="ai-question" rows="3" maxlength="2000" placeholder="例如：下次胸训要不要加重量？"></textarea>
   <button class="primary wide" data-action="ai-send" ${disabled?'disabled':''}>发送问题</button>
   <p class="footnote">回答由千问生成，可能不准确；请以实际记录为准，不作为医疗意见。对话只保存在本机。</p>
  </section>`;
 }

 function bubble(item){
  const who=item.role==='user'?'你':'AI';
  return `<article class="ai-message ${item.role==='user'?'user':'assistant'}"><span class="ai-role">${who}</span><p class="ai-text">${esc(item.content)}</p></article>`;
 }

 function live(){
  const node=query('#ai-live');
  if(node)node.textContent=streaming?.text||'正在思考…';
 }

 function saveSettings(prior){
  try{
   const typed=String(query('#ai-key')?.value??'').trim();
   const apiKey=typed||prior?.apiKey||'';
   if(!apiKey){toast('请先填写 API Key');return;}
   if(apiKey.length>AI_KEY_MAX){toast('API Key 过长，请检查是否粘贴了多余内容');return;}
   const custom=String(query('#ai-model-custom')?.value??'').trim();
   const model=custom||String(query('#ai-model')?.value??'').trim()||AI_MODELS[0].id;
   if(model.length>80){toast('模型名过长');return;}
   writeAISettings(storage,{apiKey,model,consentAt:prior?.consentAt??null});
   toast('AI 设置已保存在这台设备');
   render();
  }catch(error){toast('保存失败：'+error.message);}
 }

 async function test(prior){
  if(testing)return;
  const typed=String(query('#ai-key')?.value??'').trim();
  const apiKey=typed||prior?.apiKey||'';
  const custom=String(query('#ai-model-custom')?.value??'').trim();
  const model=custom||String(query('#ai-model')?.value??'').trim()||prior?.model||AI_MODELS[0].id;
  if(!apiKey){toast('请先填写 API Key');return;}
  if(!online()){toast('测试连接需要联网');return;}
  testing=true;
  toast('正在测试连接…');
  try{await testConnection({apiKey,model});toast('连接成功 · '+model);}
  catch(error){toast('连接失败：'+error.message);}
  finally{testing=false;}
 }

 function forget(){
  confirmAction('清除本机 AI 设置？','会删除这台设备上的 API Key 和全部 AI 对话，不影响训练、健康和计划。','清除 Key 和对话',()=>{
   try{clearAISettings(storage);}catch(error){toast('清除失败：'+error.message);return false;}
   chat=[];errorText='';lastRun=null;render();
  });
 }

 function preview(){
  const info=context();
  if(info.error){errorText=info.error;render();return;}
  showDialog('将发送的内容',`<p class="footnote">约 ${info.charCount} 字${info.truncated?'（超出长度，已截断）':''}。只发送这份本机生成的报告，不发送健康原始记录、训练备注或 Key。</p><textarea id="ai-preview-text" readonly rows="14" aria-label="将发送的报告">${esc(info.text)}</textarea><button type="button" class="outline wide" data-modal="copy">复制全文</button>`,null,{
   copy:async()=>{try{await navigator.clipboard.writeText(info.text);toast('已复制');}catch{toast('无法自动复制，请长按文本选择');}}
  });
 }

 function ensureConsent(current,next){
  if(current.consentAt)return next();
  const info=context();
  if(info.error){errorText=info.error;render();return;}
  showDialog('启用 AI 分析',`<p>发送时，这台设备会把下面这份精简训练报告发送到阿里云百炼（模型 ${esc(current.model)}）。训练和健康原始记录仍在本机，不会自动上传其他内容。</p><p class="footnote">每次生成或追问都会重新发送这份报告。可以先看内容再决定。</p><textarea id="ai-consent-preview" readonly rows="8" aria-label="将发送的报告">${esc(info.text)}</textarea><label class="check-label"><input type="checkbox" name="consent">我已了解并同意发送这份精简报告</label><button type="button" class="outline wide" data-modal="cancel">取消</button>`,fd=>{
   if(!fd.has('consent')){toast('请先勾选同意');return;}
   try{writeAISettings(storage,{...current,consentAt:new Date().toISOString()});}
   catch(error){toast('无法保存：'+error.message);return;}
   query('#modal').close();
   next();
  },{cancel:()=>query('#modal').close()},'同意并开始');
 }

 function begin({question,kind}){
  if(streaming)return;
  const current=settings();
  if(!current){toast('请先保存 API Key');return;}
  if(!online()){toast('AI 需要联网');return;}
  const text=String(question??'').trim();
  if(!text){toast('请先输入问题');return;}
  if(text.length>2000){toast('问题最多 2000 字');return;}
  const info=context();
  if(info.error){errorText=info.error;render();return;}
  ensureConsent(current,()=>start(current,info,text,kind));
 }

 async function start(current,info,question,kind){
  if(streaming)return;
  errorText='';lastRun=null;
  chat.push({role:'user',content:question,at:Date.now(),kind});
  writeAIChat(storage,chat);
  streaming={text:'',controller:new AbortController()};
  render();
  try{
   const result=await streamChat({
    apiKey:current.apiKey,model:current.model,
    messages:messagesForAI({context:info.text,history:chat.slice(0,-1),question}),
    signal:streaming.controller.signal,
    onDelta:delta=>{if(!streaming)return;streaming.text+=delta;live();}
   });
   chat.push({role:'assistant',content:result.text,at:Date.now(),kind});
  }catch(error){
   if(streaming?.controller.signal.aborted){
    chat.push({role:'assistant',content:'（已停止生成）',at:Date.now(),kind:'stopped'});
   }else{
    errorText=error.message||'AI 请求失败';
    lastRun={question,kind};
   }
  }finally{
   streaming=null;writeAIChat(storage,chat);render();
  }
 }

 function retry(){
  if(!lastRun||streaming)return;
  const pending=lastRun;lastRun=null;
  if(chat.at(-1)?.role==='user'&&chat.at(-1).content===pending.question){chat.pop();writeAIChat(storage,chat);}
  begin(pending);
 }

 function action(name){
  if(!name.startsWith('ai-'))return false;
  const current=settings();
  if(name==='ai-save')saveSettings(current);
  else if(name==='ai-test')test(current);
  else if(name==='ai-forget')forget();
  else if(name==='ai-preview')preview();
  else if(name==='ai-analyze')begin({question:ANALYZE_REQUEST,kind:'analyze'});
  else if(name==='ai-plan')begin({question:PLAN_REQUEST,kind:'plan'});
  else if(name==='ai-send')begin({question:query('#ai-question')?.value,kind:'chat'});
  else if(name==='ai-stop')streaming?.controller.abort('user');
  else if(name==='ai-retry')retry();
  else if(name==='ai-clear')confirmAction('清空 AI 对话？','只删除本机的对话记录，不影响训练、健康和计划。','清空对话',()=>{chat=[];writeAIChat(storage,chat);errorText='';lastRun=null;render();});
  return true;
 }

 return {page,action};
}
