import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,exercise,start,record,finish} from '../dist/data.js';
import {buildReportForAI} from '../dist/ai-context.js';
import {buildChatBrief,buildDayBrief} from '../dist/ai-brief.js';

const DAY=864e5;
const NOW=Date.parse('2026-11-30T12:00:00+08:00');
const health={format:'rainlift-health',version:1,timeZone:'Asia/Shanghai',records:[],lastImportAt:null};

function bigTraining(){
 const training=initial(),plan=training.plans[0];
 plan.exercises=Array.from({length:12},(_,index)=>({...exercise('动作'+String(index+1).padStart(2,'0'),20+index),group:'胸'}));
 for(let session=0;session<5;session++){
  start(training,plan.id);
  for(const movement of training.active.movements)for(let set=0;set<3;set++)record(training,movement.id,8+set,movement.exercise.weight,false,NOW-session*DAY+set*1000);
  finish(training);
 }
 training.history.forEach((current,index)=>{
  current.started=NOW-(index+1)*DAY;current.ended=current.started+3600000;
  for(const movement of current.movements)for(const set of movement.sets)set.date=current.started+1000;
 });
 training.history[0].note='私人备注不要发送';
 return training;
}

test('the chat brief caps the payload, lists only recent top actions and keeps notes out',()=>{
 const training=bigTraining(),report=buildReportForAI(training,health,{now:NOW});
 const brief=buildChatBrief(report,{training});
 assert.ok(brief.charCount<=4000);
 assert.equal(brief.truncated,false);
 assert.match(brief.text,/训练数据/);
 assert.match(brief.text,/近 7 天/);
 assert.match(brief.text,/拉 · 背部与二头 · 动作01/);
 assert.match(brief.text,/动作10/);
 assert.match(brief.text,/2026-11-29/);
 assert.match(brief.text,/2026-11-28/);
 assert.match(brief.text,/2026-11-27/);
 assert.equal(brief.text.includes('2026-11-26'),false);
 assert.equal(brief.text.includes('动作11'),false);
 assert.equal(brief.text.includes('私人备注不要发送'),false);
 assert.equal(brief.text.includes('第二部分：关键动作表现'),false);
 assert.equal(brief.text.includes('历次：'),false);
 assert.equal(brief.text.includes('只依据本简报'),false);
 assert.equal(brief.text.includes('建议不修改计划'),false);
 assert.equal(brief.text.includes('未列出的历史'),false);
 assert.equal(brief.text.includes('无可用数据'),false);
 assert.match(brief.text,/历史 5 次/);
});

test('brief health lines use recent averages instead of every date',()=>{
 const report=buildReportForAI(bigTraining(),health,{now:NOW});
 report.health={hasUsableData:true,period:{lastDate:'2026-11-30',historicalRange:false},trends:[
  {type:'sleep',source:'合成 Watch',unit:'min',values:[{date:'2026-11-28',value:420},{date:'2026-11-29',value:400},{date:'2026-11-30',value:380}]},
  {type:'hrv',source:'合成 Watch',unit:'ms',values:[{date:'2026-11-29',value:45},{date:'2026-11-30',value:43}]}
 ]};
 const brief=buildChatBrief(report,{training:bigTraining()});
 assert.match(brief.text,/睡眠 6\.7 小时/);
 assert.match(brief.text,/HRV 44 ms/);
 assert.equal(brief.text.includes('不是恢复评分'),false);
 assert.equal(brief.text.includes('只作描述'),false);
});

test('the day brief is a few lines and points to plan, evidence and rules',()=>{
 const report=buildReportForAI(bigTraining(),health,{now:NOW});
 const brief=buildDayBrief(report);
 assert.ok(brief.charCount<=1200);
 assert.match(brief.text,/训练频率/);
 assert.match(brief.text,/历史/);
 assert.equal(brief.text.includes('<plan>'),false);
 assert.equal(brief.text.includes('为准'),false);
});

test('a tight cap truncates at a line boundary and says so',()=>{
 const report=buildReportForAI(bigTraining(),health,{now:NOW});
 const brief=buildChatBrief(report,{maxChars:400,training:bigTraining()});
 assert.equal(brief.truncated,true);
 assert.ok(brief.charCount<=400+80);
 assert.match(brief.text,/已截断/);
});
