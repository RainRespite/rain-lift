import {AI_KEY_MAX,AI_MODELS,clearAISettings,maskKey,readAIChat,readAISettings,streamChat,testConnection,writeAIChat,writeAISettings} from './ai-client.js?v=2.4.1';
import {ANALYZE_REQUEST,SCIENCE_REFS,SCIENCE_REFERENCES,TRAINING_PRINCIPLES,buildReportForAI,libraryCandidatesPayload,messagesForAI,messagesForDayPlan,messagesForLibraryDay} from './ai-context.js?v=2.4.1';
import {buildChatBrief,buildDayBrief} from './ai-brief.js?v=2.4.1';
import {buildDayDetail} from './ai-plan.js?v=2.4.1';
import {clearDayDraft,dayApplyPayload,parseDayRecommendation,parseLibraryRecommendation,readDayDraft,toggleDayExercise,updateDayExercise,writeDayDraft} from './ai-day.js?v=2.4.1';
import {buildDayScience,readiness,weeklyVolume} from './training-science.js?v=2.4.1';
import {dailyExercises,dayKey,exerciseGroupLabel,libraryExercises,todayExercises,usedExerciseGroups} from './data.js?v=2.4.1';
import {getExerciseLoadType} from './exercise-meta.js?v=2.4.1';

// The AI tab is read-only: it never writes training, health, metadata or plans.
// The report is generated locally and only leaves the device after an explicit send.
export function createAIUI({storage,training,trainingError=()=>null,reportInputs,profile=()=>null,esc,showDialog,confirmAction,toast,render,query,navigator,applyDay=()=>false,planByID=()=>null,openDayPlan=()=>{}}){
 let chat=readAIChat(storage),streaming=null,errorText='',lastRun=null,testing=false,dayRun=null,dayError='',dayMode='',dayGroup='',dayCount=4;

 const online=()=>navigator.onLine!==false;
 const settings=()=>readAISettings(storage);

 function buildContext(mode='chat'){
  try{
   const inputs=reportInputs();
   if(inputs?.error)throw Error(inputs.error);
   const loadError=trainingError();
   if(loadError)throw Error(loadError);
   const data=training(),report=buildReportForAI(data,inputs.health,{metadata:inputs.metadata,profile:profile()});
   return mode==='day'?buildDayBrief(report):buildChatBrief(report,{training:data});
  }catch(error){return {error:'无法生成本机报告：'+error.message};}
 }
 function context(){return buildContext('chat');}
 function dayContext(){return buildContext('day');}

 function page(){
  const current=settings(),info=current?context():null,offline=!online();
  const model=current?.model??AI_MODELS[0].id;
  const disabled=offline||!!streaming||testing||!!info?.error;
  const count=chat.filter(item=>item.role==='user').length;
  return `<p class="eyebrow">本机报告 · 只读分析</p><h1>AI 助手</h1>
   <p class="muted">用你自己的阿里云百炼 API Key，让千问解读训练报告并回答问题。今日推荐请到「训练 → 今日训练」生成；AI 不会自动改固定计划。</p>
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
   <p>本次发送约 ${info.charCount} 字（训练简报，上限 4000）${info.truncated?'（已截断）':''}。每次生成或提问都会重发这份简报；完整报告请在「健康与 AI」手动导出。</p>
   <button class="primary wide" data-action="ai-analyze" ${disabled?'disabled':''}>生成解读</button>
   <button class="outline wide" data-action="ai-day-open">去今日训练生成推荐</button>
   <button class="outline wide" data-action="ai-preview">查看将发送的内容</button>
   <p class="footnote">只发送报告；训练备注、健康原始记录和你的 Key 不会出现在发送内容里。今日推荐需在今日页确认后才应用。</p>
  </section>`;
 }

 function chatCard(disabled,count){
  return `<section class="ai-chat-card">
   <div class="row section-heading"><h2>对话 <span class="count">${count}</span></h2>${chat.length?'<button class="text-button" data-action="ai-clear">清空对话</button>':''}</div>
   ${errorText?`<aside class="warning">${esc(errorText)}${lastRun?'<button class="text-button" data-action="ai-retry">重试上一条</button>':''}</aside>`:''}
   <div class="ai-messages" aria-live="polite">${chat.map((item,index)=>bubble(item,index)).join('')}${streaming?`<article class="ai-message assistant"><span class="ai-role">AI</span><p id="ai-live" class="ai-text">${esc(streaming.text||'正在思考…')}</p><button class="text-button" data-action="ai-stop">停止生成</button></article>`:''}</div>
   ${!chat.length&&!streaming?'<p class="muted">先点「生成解读」，或在下面直接提问。例如：最近一个月哪些动作在进步？</p>':''}
   <label for="ai-question" class="note-label">提问 <span>最多 2000 字</span></label>
   <textarea id="ai-question" rows="3" maxlength="2000" placeholder="例如：下次胸训要不要加重量？"></textarea>
   <button class="primary wide" data-action="ai-send" ${disabled?'disabled':''}>发送问题</button>
   <p class="footnote">回答由千问生成，可能不准确；请以实际记录为准，不作为医疗意见。每次提问只保留当前这一问一答，可在回答下删除。</p>
  </section>`;
 }

 function bubble(item,index){
  const who=item.role==='user'?'你':'AI';
  return `<article class="ai-message ${item.role==='user'?'user':'assistant'}"><span class="ai-role">${who}</span><p class="ai-text">${esc(item.content)}</p><button class="text-button" data-action="ai-msg-delete" data-index="${index}">删除这一问一答</button></article>`;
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
   writeAISettings(storage,{apiKey,model,consentAt:prior?.consentAt??null,dayConsentAt:prior?.dayConsentAt??null});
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
  confirmAction('清除本机 AI 设置？','会删除这台设备上的 API Key、全部 AI 对话和今日推荐草稿，不影响训练、健康和计划。','清除 Key 和对话',()=>{
   try{clearAISettings(storage);clearDayDraft(storage);}catch(error){toast('清除失败：'+error.message);return false;}
   chat=[];errorText='';lastRun=null;dayError='';render();
  });
 }

 function preview(){
  const info=context();
  if(info.error){errorText=info.error;render();return;}
  showDialog('将发送的内容（训练简报）',`<p class="footnote">约 ${info.charCount} 字${info.truncated?'（已截断）':''}。只发送这份本机生成的简报；完整报告不会随提问发送，不含健康原始记录、训练备注或 Key。</p><textarea id="ai-preview-text" readonly rows="14" aria-label="将发送的训练简报">${esc(info.text)}</textarea><button type="button" class="outline wide" data-modal="copy">复制全文</button>`,null,{
   copy:async()=>{try{await navigator.clipboard.writeText(info.text);toast('已复制');}catch{toast('无法自动复制，请长按文本选择');}}
  });
 }

 function ensureConsent(current,next,{label='',preview='',scope='chat',info:provided=null}={}){
  const granted=scope==='day'?current.dayConsentAt:current.consentAt;
  if(granted)return next();
  const info=provided??context();
  if(info.error){errorText=info.error;render();return;}
  const shown=(typeof info?.text==='string'?info.text:'')+(preview?`\n\n---\n${preview}`:'');
  showDialog(scope==='day'?'启用 AI 今日推荐':'启用 AI 分析',`<p>发送时，这台设备会把下面这份${scope==='day'?'今日推荐数据':'训练简报'}${label?`和${esc(label)}`:''}发送到阿里云百炼（模型 ${esc(current.model)}）。训练和健康原始记录仍在本机，不会自动上传其他内容。</p><p class="footnote">每次生成或提问都会重新发送这些上下文。可以先看内容再决定。</p><textarea id="ai-consent-preview" readonly rows="8" aria-label="将发送的内容">${esc(shown)}</textarea><label class="check-label"><input type="checkbox" name="consent">我已了解并同意发送上述内容</label><button type="button" class="outline wide" data-modal="cancel">取消</button>`,fd=>{
   if(!fd.has('consent')){toast('请先勾选同意');return;}
   try{writeAISettings(storage,{...current,[scope==='day'?'dayConsentAt':'consentAt']:new Date().toISOString()});}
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
  chat=[{role:'user',content:question,at:Date.now(),kind}];
  writeAIChat(storage,chat);
  streaming={text:'',controller:new AbortController()};
  render();
  try{
   const result=await streamChat({
    apiKey:current.apiKey,model:current.model,
    messages:messagesForAI({context:info.text,history:chat.slice(0,-1),question}),
    signal:streaming.controller.signal,maxTokens:600,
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

 const numberText=value=>Number(value).toLocaleString('zh-CN',{maximumFractionDigits:2});

 function scienceFor(plan){
  try{const inputs=reportInputs();return buildDayScience(training(),plan,{health:inputs?.health??null,metadata:inputs?.metadata??null});}
  catch{return null;}
 }
 function groupVolumeText(science){
  const groups=Object.values(science?.groups??{});
  if(!groups.length)return '计划动作未设置主类，周组数不参与约束';
  return groups.map(group=>`${group.group} ${group.weeklySets}/${group.max}`).join(' · ');
 }
 function libraryFor(group){
  try{return libraryExercises(training()).filter(exercise=>exerciseGroupLabel(exercise)===group);}
  catch{return [];}
 }
 function libraryGroups(){
  try{
   const available=new Set(libraryExercises(training()).map(exercise=>exerciseGroupLabel(exercise)).filter(Boolean));
   return usedExerciseGroups(training()).filter(group=>available.has(group));
  }catch{return [];}
 }
 function libraryScience(candidates){
  try{const inputs=reportInputs();return buildDayScience(training(),{exercises:candidates},{health:inputs?.health??null,metadata:inputs?.metadata??null});}
  catch{return null;}
 }
 function libraryRules(science,group){
  if(!science)return null;
  const info=science.groups?.[group];
  return {group,weeklySets:info?.weeklySets??0,min:info?.min??null,max:info?.max??null,readiness:{status:science.readiness.status,reasons:science.readiness.reasons},notes:science.notes};
 }
 function groupVolumeTextForGroup(science,group){
  const info=science?.groups?.[group];
  return info?`${group} ${info.weeklySets}/${info.max} 组`:'该主类本周还没有记录';
 }
 function readinessLabel(readiness){
  return {low:'偏低',watch:'一般',normal:'正常',unknown:'数据不足'}[readiness?.status]??'数据不足';
 }
 function rulesFor(science){
  return science?{volume:science.groups,readiness:{status:science.readiness.status,reasons:science.readiness.reasons},ungroupedSets:science.volume.ungroupedSets,notes:science.notes}:null;
 }
 function evidenceForAI(science){
  const result={};
  for(const [id,item] of Object.entries(science?.evidence??{}))result[id]={recent:(item.recent??[]).slice(0,5),suggest:item.suggest};
  return result;
 }
 function dayCard(plan){
  const current=settings(),draft=readDayDraft(storage,plan,{training:training()}),running=dayRun?.planID===plan.id;
  const groups=libraryGroups(),
   optionalCount=(plan?.exercises??[]).filter(exercise=>exercise.optional).length,
   mode=draft?(draft.mode==='library'?'library':'plan'):(dayMode||'plan'),
   todayPicks=(()=>{try{return dailyExercises(training(),plan);}catch{return [];}})();
  if(!dayGroup||!groups.includes(dayGroup)){
   const preferred=exerciseGroupLabel(plan?.exercises?.[0]);
   dayGroup=preferred&&groups.includes(preferred)?preferred:groups[0]??'';
  }
  const selectedGroup=draft?.mode==='library'?(draft.group??dayGroup):dayGroup;
  const candidates=libraryFor(selectedGroup);
  const planScience=scienceFor(plan),libScience=mode==='library'?libraryScience(candidates):null;
  const science=mode==='library'?libScience:planScience;
  let body='';
  if(!current){
   body=`<p class="footnote">在「AI」保存百炼 Key 后，可让 AI 从动作库选今天动作并给出组次重量。</p><button class="outline wide" data-action="nav" data-view="ai">去设置 AI</button>`;
  }else if(running){
   body=`<p class="muted">${dayRun.mode==='library'?'AI 正在从动作库生成推荐…':'AI 正在生成今日推荐…'}</p><button class="outline wide" data-action="ai-day-stop" data-plan="${esc(plan.id)}">停止生成</button>`;
  }else{
   const modeSwitch=`<div class="ai-day-modes"><button class="${mode==='plan'?'selected':''}" data-action="ai-day-mode" data-mode="plan">按计划</button><button class="${mode==='library'?'selected':''}" data-action="ai-day-mode" data-mode="library">按动作库</button></div>`;
   if(dayError)body+=`<aside class="warning">${esc(dayError)}</aside>`;
   if(draft){
    body+=`<p class="muted">${esc(draft.summary)}</p>${draft.planWhy?`<p class="footnote">${esc(draft.planWhy)}</p>`:''}${Array.isArray(draft.notes)&&draft.notes.length?`<aside class="warning">${draft.notes.map(esc).join('<br>')}</aside>`:''}<div class="ai-day-list">${draft.exercises.map(row=>dayRow(plan,row)).join('')}</div>`;
    body+=`<div class="ai-day-actions"><button class="primary wide" data-action="ai-day-apply" data-plan="${esc(plan.id)}">采用为今日计划</button><button class="outline" data-action="ai-day-regenerate" data-plan="${esc(plan.id)}">重新生成</button><button class="text-button" data-action="ai-day-clear" data-plan="${esc(plan.id)}">清除推荐</button></div>`;
    const usedRefs=[...new Set(draft.exercises.flatMap(row=>(row.evidence??[]).map(item=>item.ref).filter(Boolean)))];
    body+=`<p class="footnote">${draft.appliedAt?'已应用到今天；修改后需再次采用。':(draft.mode==='library'?'采用后今天按推荐保留或跳过固定动作，固定计划本身不变。':'采用只改今天的选择和组次/重量，不改固定计划。')}${draft.ignored?` 已忽略 ${draft.ignored} 个不在${draft.mode==='library'?'候选':'计划'}中的动作。`:''}</p>`;
    if(usedRefs.length)body+=`<details class="ai-settings"><summary>参考文献</summary><ul>${usedRefs.map(id=>`<li>${esc(id)}：${esc(SCIENCE_REFS[id]?.cite??'')}</li>`).join('')}</ul></details>`;
   }else{
    body+=modeSwitch;
    if(mode==='plan'){
     const goal=settings()?.goal??'hypertrophy';
     body+=`<p class="footnote">训练目标</p><div class="ai-day-groups">${[['hypertrophy','增肌'],['strength','力量'],['mixed','兼顾']].map(([value,label])=>`<button class="${goal===value?'selected':''}" data-action="ai-day-goal" data-goal="${value}">${label}</button>`).join('')}</div>`;
     body+=`<p class="footnote">AI 会从本计划的固定、当日选和今天已选动作中挑选，给出组数、次数和重量；生成后可逐项调整，再采用到今天。</p><button class="primary wide" data-action="ai-day-generate" data-plan="${esc(plan.id)}" data-mode="plan" ${!online()?'disabled':''}>AI 生成今日推荐</button>`;
     if(!optionalCount&&!todayPicks.length)body+=`<p class="footnote">这个计划没有「当日选」动作：AI 只能调整固定动作的组次/重量。想让它有更多选择，可以先用「＋ 从动作库添加当日动作」或改用「按动作库」。</p>`;
    }else if(!groups.length){
     body+=`<p class="footnote">动作库还没有设置主类的动作。先去「动作库」给动作设置主类。</p>`;
    }else{
     body+=`<p class="footnote">从动作库按主类挑动作；采用后今天会按推荐保留或跳过固定动作，固定计划本身不变。</p>`;
     body+=`<div class="ai-day-groups">${groups.map(group=>`<button class="${group===selectedGroup?'selected':''}" data-action="ai-day-group" data-group="${esc(group)}">${esc(group)}</button>`).join('')}</div>`;
     const planGroup=exerciseGroupLabel(plan?.exercises?.[0]);
     if(planGroup&&selectedGroup&&planGroup!==selectedGroup)body+=`<p class="footnote">当前计划是「${esc(plan.name)}」，本次推荐主类为「${esc(selectedGroup)}」；开始训练后历史仍记在当前计划名下。</p>`;
     body+=`<p class="footnote">动作数量</p><div class="ai-day-groups">${[2,3,4,5,6].map(count=>`<button class="${count===dayCount?'selected':''}" data-action="ai-day-count" data-count="${count}">${count} 个</button>`).join('')}</div>`;
     body+=`<button class="primary wide" data-action="ai-day-generate" data-plan="${esc(plan.id)}" data-mode="library" data-group="${esc(selectedGroup)}" data-count="${dayCount}" ${!online()||!candidates.length?'disabled':''}>AI 从动作库推荐</button>`;
    }
   }
  }
  const scienceBlock=`<p class="footnote">近 7 天：${esc(mode==='library'?groupVolumeTextForGroup(libScience,selectedGroup):groupVolumeText(planScience))} · 恢复：${esc(readinessLabel(science?.readiness))}</p>${science?.readiness?.status==='low'?`<aside class="warning">${esc(science.readiness.reasons.join('；'))}${mode==='library'?'；今天不加重。':'；今天不加重，可选动作减 1 组。'}</aside>`:''}<details class="ai-settings"><summary>推荐依据（训练科学）</summary><ul>${TRAINING_PRINCIPLES.map(item=>`<li>${esc(item.text)} <span class="muted">（${esc(item.source)}）</span></li>`).join('')}</ul><p class="footnote">参考：${SCIENCE_REFERENCES.map(esc).join('；')}。这些是通用训练原则，不构成医疗或康复建议。</p></details>`;
  const countLabel=draft?(draft.mode==='library'?`动作库 · ${draft.group||''}`:(todayPicks.length?`今日已选 ${todayPicks.length}`:(optionalCount?`${optionalCount} 个当日选`:'仅固定'))):(mode==='library'?`${selectedGroup||'未选主类'} · 库动作`:(todayPicks.length?`今日已选 ${todayPicks.length}`:(optionalCount?`${optionalCount} 个当日选`:'仅固定')));
  return `<section class="ai-day-card"><div class="row section-heading"><h2>AI 今日推荐</h2><span class="count">${countLabel}</span></div>${scienceBlock}${body}</section>`;
 }

 function dayRow(plan,row){
  const setTypeLabel={working:'工作',warmup:'热身',drop:'递减',failure:'力竭'},
   setLines=row.setPlan?.length?`<div class="ai-day-sets">${row.setPlan.map(set=>`<span>${set.index}. ${setTypeLabel[set.type]??set.type} ${numberText(set.weight)}${esc(row.unit)}×${set.reps}${set.rest?` · 休息 ${set.rest}s`:''}${set.note?` · ${esc(set.note)}`:''}</span>`).join('')}</div>`:`<p class="ai-day-values">${row.sets} 组 × ${row.reps.join('/')} 次 · ${numberText(row.weight)} ${esc(row.unit)}</p>`,
   badge=row.source==='library'?'动作库':row.fixed?'固定':'当日选';
  return `<div class="ai-day-row${row.include===false?' off':''}"><div class="row"><b>${esc(row.name)}</b><span class="badge">${badge}${row.trend?` · ${esc(row.trend)}`:''}</span></div>${setLines}${row.why?`<p class="footnote">${esc(row.why)}</p>`:''}${Array.isArray(row.evidence)&&row.evidence.length?`<div class="ai-day-evidence">${row.evidence.map(item=>`<span>[${esc(item.tag)}] ${esc(item.claim)}${item.ref?` · ${esc(item.ref)}`:''}</span>`).join('')}</div>`:''}${Array.isArray(row.guardNotes)&&row.guardNotes.length?`<p class="footnote">${row.guardNotes.map(esc).join('；')}</p>`:''}${row.next?`<p class="footnote">下次：${esc(row.next)}</p>`:''}<div class="mini-actions">${row.fixed?'':`<button data-action="ai-day-toggle" data-plan="${esc(plan.id)}" data-id="${esc(row.id)}">${row.include===false?'加入今天':'今天不练'}</button>`}<button data-action="ai-day-edit" data-plan="${esc(plan.id)}" data-id="${esc(row.id)}">调整组次/重量</button></div></div>`;
 }

 function dayGenerate(plan,button={}){
  if(dayRun)return;
  if(!plan){toast('找不到这个计划，请返回训练首页重试');return;}
  const current=settings();
  if(!current){toast('请先在 AI 页保存 API Key');return;}
  if(!online()){toast('AI 需要联网');return;}
  const draft=readDayDraft(storage,plan,{training:training()});
  if(button?.dataset?.mode==='library'||button?.dataset?.mode==='plan'){
   dayMode=button.dataset.mode;
   if(dayMode==='library'){dayGroup=button.dataset.group||dayGroup;dayCount=Number(button.dataset.count)||dayCount;}
  }else if(draft?.mode==='library'){
   dayMode='library';dayGroup=draft.group||dayGroup;dayCount=draft.count||dayCount;
  }else if(draft)dayMode='plan';
  if(dayMode==='library'){dayGenerateLibrary(plan,current);return;}
  let selected=[];
  try{selected=todayExercises(training(),plan);}
  catch(error){dayError=error.message||'无法读取今天动作';render();return;}
  if(!selected.length){toast('今天还没有动作：先勾选当日动作或从动作库添加');return;}
  const detail=buildDayDetail(training(),selected,{now:Date.now()}),data=dayDataFor(selected,detail);
  ensureConsent(current,()=>startDay(plan,current,data,detail,selected),{label:'今日已选动作的最近 5 次逐组记录、身体档案、本周组数与恢复状态',preview:`<data>\n${JSON.stringify(data)}\n</data>`,scope:'day',info:{text:''}});
 }

 function statsForRecent(row,externalLoad){
  const work=(row.sets??[]).filter(set=>set.type==='working'||set.type==='failure'),
   weights=work.map(set=>set.weight),reps=work.map(set=>set.reps),
   e1rmRows=externalLoad?work.filter(set=>set.reps<=12).map(set=>({...set,e1rm:set.weight*(1+set.reps/30)})):[],
   e1rms=e1rmRows.map(set=>set.e1rm),
   rpes=work.map(set=>set.rpe).filter(value=>Number.isFinite(value)),
   round=(value,digits=1)=>Math.round(value*10**digits)/10**digits,
   setRecord=set=>set?{weight:set.weight,reps:set.reps,...(Number.isFinite(set.rpe)?{rpe:set.rpe}:{})}:null,
   topSet=work.reduce((best,set)=>!best||set.weight>best.weight||(set.weight===best.weight&&set.reps>best.reps)?set:best,null),
   maxRepsSet=work.reduce((best,set)=>!best||set.reps>best.reps||(set.reps===best.reps&&set.weight>best.weight)?set:best,null),
   bestE1rmSet=e1rmRows.reduce((best,set)=>!best||set.e1rm>best.e1rm?set:best,null);
  return {
   date:row.date??null,
   topSet:setRecord(topSet),
   bestE1rmSet:bestE1rmSet?{...setRecord(bestE1rmSet),e1rm:round(bestE1rmSet.e1rm)}:null,
   maxRepsSet:setRecord(maxRepsSet),
   topWeight:weights.length?Math.max(...weights):null,
   topReps:reps.length?Math.max(...reps):null,
   e1rm:e1rms.length?round(Math.max(...e1rms)):null,
   volumeLoad:work.reduce((sum,set)=>sum+set.weight*set.reps,0),
   avgReps:reps.length?round(reps.reduce((a,b)=>a+b,0)/reps.length):null,
   avgRpe:rpes.length?round(rpes.reduce((a,b)=>a+b,0)/rpes.length):null
  };
 }
 function dayDataFor(selected,detail){
  const now=Date.now(),data=training(),inputs=reportInputs(),volume=weeklyVolume(data,{now}),groups={},profileData=profile()??{},history=data.history??[];
  const first=history.reduce((min,session)=>Number.isFinite(session.started)?Math.min(min,session.started):min,Infinity);
  for(const e of selected){const group=exerciseGroupLabel(e);if(!group)continue;groups[group]??={setsLast7d:0,sessionsLast7d:0,hoursSinceLast:null,selectedToday:0};groups[group].selectedToday++;}
  for(const [group,entry] of Object.entries(groups)){const info=volume.groups[group];entry.setsLast7d=info?.sets??0;entry.sessionsLast7d=info?.sessions??0;entry.hoursSinceLast=info?.lastTrainedAt?Math.round((now-info.lastTrainedAt)/3600000):null;}
  return {
   date:dayKey(now),
   profile:{bodyWeightKg:profileData.current?.weightKg??null},
   preferences:{goal:settings()?.goal??'hypertrophy',includeWarmup:false},
   history:{totalSessions:history.length,firstSessionDate:Number.isFinite(first)?new Date(first).toISOString().slice(0,10):null,sessionsLast28d:history.filter(session=>session.ended!=null&&Number.isFinite(session.started)&&session.started>=now-28*86400000).length},
   weeklyVolume:groups,
   readiness:readiness(inputs?.health??null,{now}),
   exercises:selected.map(e=>{
    const item=detail[e.id]??{recent:[],lastTrainedHoursAgo:null},
     loadType=getExerciseLoadType(data,e,inputs?.metadata??null);
    const recentRows=item.recent??[];
    item.loadMode=loadType==='unknown'&&recentRows.some(row=>row.loadMode==='external')?'external':loadType;
    const stats=recentRows.map(row=>statsForRecent(row,item.loadMode==='external'&&(row.loadMode==='external'||row.loadMode==='legacy'||row.loadMode==null))),
     bestE1rmSet=stats.map(row=>row.bestE1rmSet&&({...row.bestE1rmSet,date:row.date})).filter(Boolean).sort((a,b)=>b.e1rm-a.e1rm)[0]??null,
     highEffortSets=item.loadMode==='external'?recentRows.slice(0,3).flatMap((row,index)=>(row.sets??[]).filter(set=>(set.type==='working'||set.type==='failure')&&Number.isFinite(set.rpe)&&set.rpe>=9.5&&!recentRows.slice(0,index).some(newer=>(newer.sets??[]).some(later=>(later.type==='working'||later.type==='failure')&&later.weight>=set.weight&&later.reps>=set.reps))).map(set=>({date:row.date,weight:set.weight,reps:set.reps,rpe:set.rpe}))):[];
    return {
     id:e.id,name:e.name,group:exerciseGroupLabel(e),unit:e.unit,
     loadMode:item.loadMode==='bodyweight'?'bodyweight_plus_extra':(item.loadMode==='unknown'?'external':item.loadMode),
     step:e.step,defaultWeight:e.weight,repRange:[Math.min(...e.reps),Math.max(...e.reps)],
     defaultTarget:e.target,defaultRest:e.rest,
     lastTrainedHoursAgo:item.lastTrainedHoursAgo,recent:item.recent,
     stats,latestTopSet:stats[0]?.topSet??null,bestE1rmSet,bestE1rm:bestE1rmSet?.e1rm??null,highEffortSets
    };
   })
  };
 }

 function dayGenerateLibrary(plan,current){
  const groups=libraryGroups();
  if(!dayGroup||!groups.includes(dayGroup))dayGroup=groups[0]??'';
  const candidates=libraryFor(dayGroup);
  if(!candidates.length){toast('这个主类还没有动作');return;}
  const info=dayContext();
  if(info.error){dayError=info.error;render();return;}
  const science=libraryScience(candidates);
  if(!science){dayError='无法读取最近表现';render();return;}
  const rules=libraryRules(science,dayGroup),preview=`<candidates>\n${JSON.stringify({plan:plan.name,group:dayGroup,count:dayCount,exercises:libraryCandidatesPayload(candidates)})}\n</candidates>\n\n<evidence>\n${JSON.stringify(evidenceForAI(science))}\n</evidence>\n\n<rules>\n${JSON.stringify(rules)}\n</rules>`;
  ensureConsent(current,()=>startLibrary(plan,current,info,science,dayGroup,candidates,dayCount),{label:'动作库候选动作、最近表现、周容量与恢复规则',preview,scope:'day',info});
 }

 async function startDay(plan,current,data,detail,selected){
  if(dayRun)return;
  dayError='';
  const controller=new AbortController();
  dayRun={planID:plan.id,controller};
  render();
  try{
   const result=await streamChat({apiKey:current.apiKey,model:current.model,messages:messagesForDayPlan({data}),signal:controller.signal,maxTokens:4096,timeoutMs:120000});
   const draft=parseDayRecommendation(result.text,plan,{detail,selected,now:Date.now()});
   const isMissing=row=>row.trend==='insufficient'&&String(row.why??'').startsWith('AI 未返回');
   const missing=draft.exercises.filter(isMissing);
   if(missing.length){
    const missingExercises=missing.map(row=>selected.find(exercise=>exercise.id===row.id)).filter(Boolean);
    if(missingExercises.length){
     try{
      const retry=await streamChat({apiKey:current.apiKey,model:current.model,messages:messagesForDayPlan({data:dayDataFor(missingExercises,detail)}),signal:controller.signal,maxTokens:4096,timeoutMs:120000});
      const retryDraft=parseDayRecommendation(retry.text,plan,{detail,selected:missingExercises,now:Date.now()});
      const byID=new Map(retryDraft.exercises.filter(row=>!isMissing(row)).map(row=>[row.id,row]));
      if(byID.size)draft.exercises=draft.exercises.map(row=>byID.get(row.id)??row);
     }catch{}
    }
   }
   const stillMissing=draft.exercises.filter(isMissing).length;
   if(stillMissing)draft.notes=[...(draft.notes??[]),`${stillMissing} 个动作 AI 仍未返回，已用默认值`].slice(0,4);
   writeDayDraft(storage,draft);
   toast('今日推荐已生成，可调整后采用');
  }catch(error){
   if(controller.signal.aborted)toast('已停止生成');
   else dayError=error.message||'AI 生成失败';
  }finally{dayRun=null;render();}
 }

 async function startLibrary(plan,current,info,science,group,candidates,count){
  if(dayRun)return;
  dayError='';
  const controller=new AbortController();
  dayRun={planID:plan.id,controller,mode:'library'};
  render();
  try{
   const evidence=evidenceForAI(science),rules=libraryRules(science,group);
   const result=await streamChat({apiKey:current.apiKey,model:current.model,messages:messagesForLibraryDay({context:info.text,plan,group,candidates,evidence,rules,count}),signal:controller.signal,maxTokens:1200,timeoutMs:120000});
   const draft=parseLibraryRecommendation(result.text,plan,{group,candidates,evidence,science,count});
   writeDayDraft(storage,draft);
   toast('动作库推荐已生成，可调整后采用');
  }catch(error){
   if(controller.signal.aborted)toast('已停止生成');
   else dayError=error.message||'AI 生成失败';
  }finally{dayRun=null;render();}
 }

 function dayApply(plan){
  if(!plan)return;
  const draft=readDayDraft(storage,plan,{training:training()});
  if(!draft){toast('没有可采用的推荐');return;}
  const payload=dayApplyPayload(draft);
  let applied=false;
  try{applied=applyDay(plan.id,payload)!==false;}
  catch(error){toast(error.message);return;}
  if(!applied)return;
  draft.appliedAt=Date.now();
  try{writeDayDraft(storage,draft);}catch{}
  toast('已应用到今天');
  render();
 }

 function dayToggle(plan,id){
  const draft=readDayDraft(storage,plan,{training:training()});
  if(!draft)return;
  try{
   toggleDayExercise(draft,id);delete draft.appliedAt;writeDayDraft(storage,draft);render();
  }catch(error){toast(error.message);}
 }

 function dayEdit(plan,id){
  const draft=readDayDraft(storage,plan,{training:training()});
  if(!draft)return;
  const row=draft.exercises.find(exercise=>exercise.id===id);
  if(!row){toast('找不到这个推荐动作');return;}
  if(Array.isArray(row.setPlan)&&row.setPlan.length){
   showDialog('调整逐组推荐',`<p class="muted">${esc(row.name)} · ${esc(row.unit)}</p>${row.setPlan.map((set,index)=>`<div class="form-grid three"><label>组${index+1} 重量<input name="w${index}" type="number" inputmode="decimal" min="0" max="10000" step="any" value="${set.weight}" required></label><label>次数<input name="r${index}" type="number" inputmode="numeric" min="1" max="999" value="${set.reps}" required></label><label>休息秒<input name="s${index}" type="number" inputmode="numeric" min="15" max="3600" value="${set.rest??''}"></label></div>`).join('')}<p class="footnote">只影响今天，不改固定计划。修改后需再次点「采用为今日计划」。</p>`,fd=>{
    const setPlan=row.setPlan.map((set,index)=>{
     const restRaw=String(fd.get('s'+index)??'').trim();
     return {...set,weight:Number(String(fd.get('w'+index)??'').trim()),reps:Number(String(fd.get('r'+index)??'').trim()),rest:restRaw===''?null:Number(restRaw)};
    });
    try{
     updateDayExercise(draft,id,{setPlan});
     delete draft.appliedAt;
     writeDayDraft(storage,draft);
     query('#modal').close();render();
    }catch(error){toast(error.message);}
   });
   return;
  }
  showDialog('调整今日推荐',`<p class="muted">${esc(row.name)} · ${esc(row.unit)}</p><div class="form-grid"><label>组数<input name="sets" type="number" inputmode="numeric" min="1" max="99" value="${row.sets}" required></label><label>重量<input name="weight" type="number" inputmode="decimal" min="0" max="10000" step="any" value="${row.weight}" required></label></div><div class="form-grid three">${row.reps.map((reps,index)=>`<label>次数 ${index+1}<input name="r${index}" type="number" inputmode="numeric" min="1" max="999" value="${reps}" required></label>`).join('')}</div><p class="footnote">只影响今天，不改固定计划。修改后需再次点「采用为今日计划」。</p>`,fd=>{
   const rawSets=String(fd.get('sets')??'').trim(),rawWeight=String(fd.get('weight')??'').trim(),reps=[0,1,2].map(index=>Number(fd.get('r'+index)));
   if(!rawSets||!rawWeight){toast('组数和重量不能为空');return;}
   try{
    updateDayExercise(draft,id,{sets:Number(rawSets),reps,weight:Number(rawWeight)});
    delete draft.appliedAt;
    writeDayDraft(storage,draft);
    query('#modal').close();render();
   }catch(error){toast(error.message);}
  });
 }

 function dayClear(){
  try{clearDayDraft(storage);}catch(error){toast('清除失败：'+error.message);return;}
  dayError='';render();
 }

 function action(name,button={}){
  if(!name.startsWith('ai-'))return false;
  const current=settings(),plan=button?.dataset?.plan?planByID(button.dataset.plan):null;
  if(name==='ai-save')saveSettings(current);
  else if(name==='ai-test')test(current);
  else if(name==='ai-forget')forget();
  else if(name==='ai-preview')preview();
  else if(name==='ai-analyze')begin({question:ANALYZE_REQUEST,kind:'analyze'});
  else if(name==='ai-send')begin({question:query('#ai-question')?.value,kind:'chat'});
  else if(name==='ai-stop')streaming?.controller.abort('user');
  else if(name==='ai-retry')retry();
  else if(name==='ai-clear')confirmAction('清空 AI 对话？','只删除本机的对话记录，不影响训练、健康和计划。','清空对话',()=>{chat=[];writeAIChat(storage,chat);errorText='';lastRun=null;render();});
  else if(name==='ai-msg-delete'){if(streaming){toast('请先停止生成再删除');return true;}const index=Number(button.dataset.index);if(!Number.isInteger(index)||!chat[index])return true;let start=index;if(chat[start].role==='assistant')while(start>0&&chat[start].role!=='user')start--;let end=start+1;if(chat[start]?.role==='user'&&chat[end]?.role==='assistant')end+=1;chat=chat.filter((_,i)=>i<start||i>=end);try{writeAIChat(storage,chat);}catch(error){toast('删除失败：'+error.message);return true;}errorText='';lastRun=null;render();}
  else if(name==='ai-day-open')openDayPlan();
  else if(name==='ai-day-mode'){dayMode=button.dataset.mode==='library'?'library':'plan';dayError='';render();}
  else if(name==='ai-day-goal'){const current=settings();if(!current)return true;try{writeAISettings(storage,{...current,goal:button.dataset.goal});}catch(error){toast(error.message);return true;}render();}
  else if(name==='ai-day-group'){dayGroup=button.dataset.group||'';dayError='';render();}
  else if(name==='ai-day-count'){dayCount=Number(button.dataset.count)||4;dayError='';render();}
  else if(name==='ai-day-generate')dayGenerate(plan,button);
  else if(name==='ai-day-stop')dayRun?.controller.abort('user');
  else if(name==='ai-day-apply')dayApply(plan);
  else if(name==='ai-day-regenerate')dayGenerate(plan,button);
  else if(name==='ai-day-clear')dayClear();
  else if(name==='ai-day-toggle')dayToggle(plan,button.dataset.id);
  else if(name==='ai-day-edit')dayEdit(plan,button.dataset.id);
  return true;
 }

 return {page,action,dayPanel:dayCard};
}
