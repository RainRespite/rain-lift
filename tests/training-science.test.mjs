import test from 'node:test';
import assert from 'node:assert/strict';
import {weeklyVolume,readinessFromDays,applyDayScience,VOLUME_LIMITS} from '../dist/training-science.js';

const DAY=864e5;
const NOW=Date.parse('2026-11-30T12:00:00+08:00');
const dateKey=(offset)=>new Date(NOW-offset*DAY).toISOString().slice(0,10);

function day(offset,metrics){return {date:dateKey(offset),metrics};}
const metric=(type,value,source='合成 Watch')=>({type,value,source,unit:type==='sleep'?'min':type==='hrv'?'ms':'bpm'});

test('readiness turns two poor signals into a conservative low day',()=>{
 const days=[];
 for(let offset=9;offset>=0;offset--){
  const metrics=[];
  if(offset<=2)metrics.push(metric('sleep',330));
  metrics.push(metric('hrv',offset<=2?40:60));
  metrics.push(metric('resting_heart_rate',offset<=2?60:52));
  days.push(day(offset,metrics));
 }
 const result=readinessFromDays(days);
 assert.equal(result.status,'low');
 assert.equal(result.signals.sleep.status,'low');
 assert.equal(result.signals.hrv.status,'low');
 assert.equal(result.signals.resting_heart_rate.status,'low');
 assert.ok(result.reasons.some(reason=>/睡眠/.test(reason)));
});

test('readiness stays normal with healthy data and unknown without data',()=>{
 const days=[];
 for(let offset=9;offset>=0;offset--)days.push(day(offset,[metric('sleep',480),metric('hrv',60),metric('resting_heart_rate',55)]));
 assert.equal(readinessFromDays(days).status,'normal');
 assert.equal(readinessFromDays([]).status,'unknown');
});

test('weekly volume counts only evidence sets inside seven days and keeps groups separate',()=>{
 const set=(date,extra={})=>({id:'s'+Math.random(),weight:40,reps:10,date,...extra});
 const training={history:[
  {id:'a',ended:NOW-1000,movements:[{exercise:{group:'胸'},sets:[set(NOW-2*DAY),set(NOW-3*DAY),set(NOW-4*DAY),set(NOW-5*DAY,{performance:{schemaVersion:1,setType:'warmup',toFailure:false,effort:null}})]}]},
  {id:'b',ended:NOW-2000,movements:[{exercise:{group:'背'},sets:[set(NOW-1*DAY),set(NOW-2*DAY)]},{exercise:{group:undefined},sets:[set(NOW-1*DAY)]}]},
  {id:'old',ended:NOW-9*DAY,movements:[{exercise:{group:'胸'},sets:[set(NOW-8*DAY)]}]}
 ]};
 const volume=weeklyVolume(training,{now:NOW});
 assert.equal(volume.groups['胸'].sets,3);
 assert.equal(volume.groups['胸'].sessions,1);
 assert.equal(volume.groups['背'].sets,2);
 assert.equal(volume.ungroupedSets,1);
 assert.equal(volume.groups['胸'].lastTrainedAt,NOW-2*DAY);
 assert.equal(VOLUME_LIMITS['胸'].max,20);
});

test('low readiness holds weight and trims optional sets; the weekly cap yields optional first',()=>{
 const plan={exercises:[{id:'c',group:'胸',optional:false,target:3},{id:'b',group:'背',optional:true,target:3},{id:'b2',group:'背',optional:true,target:3}]};
 const science={
  readiness:{status:'low',reasons:['近期睡眠约 5.5 小时'],signals:{}},
  evidence:{c:{suggest:{baseWeight:40,basis:'最近 40kg×10'}},b:{suggest:{baseWeight:20,basis:'最近 20kg×10'}},b2:{suggest:{baseWeight:20,basis:'最近 20kg×10'}}},
  groups:{胸:{group:'胸',weeklySets:18,max:20,min:10,fixedToday:3,optional:[]},背:{group:'背',weeklySets:19,max:20,min:10,fixedToday:0,optional:[]}},
  notes:['恢复信号偏低：不加重，可选动作各减 1 组']
 };
 const draft={exercises:[
  {id:'c',fixed:true,sets:3,weight:45,include:true,why:'加一点'},
  {id:'b',fixed:false,sets:3,weight:22,include:true,why:'补容量'},
  {id:'b2',fixed:false,sets:3,weight:20,include:true,why:'补容量'}
 ]};
 applyDayScience(draft,science,plan,{now:NOW});
 assert.equal(draft.exercises[0].weight,40);
 assert.equal(draft.exercises[1].weight,20);
 assert.equal(draft.exercises[1].include,false);
 assert.equal(draft.exercises[2].sets,1);
 assert.equal(draft.exercises[2].include,true);
 assert.ok(draft.notes.some(note=>/恢复/.test(note)));
 assert.ok(draft.notes.some(note=>/背本周/.test(note)));
});

test('optional volume is skipped when the same group was trained within 48 hours',()=>{
 const plan={exercises:[{id:'c',group:'胸',optional:false,target:3},{id:'b',group:'背',optional:true,target:3}]};
 const science={readiness:{status:'normal',reasons:[],signals:{}},evidence:{},groups:{胸:{group:'胸',weeklySets:10,max:20,min:10,fixedToday:3,optional:[]},背:{group:'背',weeklySets:12,max:20,min:10,recentlyTrained:true,fixedToday:0,optional:[{id:'b',target:3}]}},notes:[]};
 const draft={exercises:[{id:'c',fixed:true,sets:3,weight:40,include:true},{id:'b',fixed:false,sets:3,weight:20,include:true}]};
 applyDayScience(draft,science,plan,{now:NOW});
 assert.equal(draft.exercises[1].include,false);
 assert.ok(draft.notes.some(note=>/48 小时/.test(note)));
});

test('weekly cap reduces optional sets without touching fixed rows',()=>{
 const plan={exercises:[{id:'c',group:'胸',optional:false,target:3},{id:'b',group:'背',optional:true,target:5}]};
 const science={readiness:{status:'normal',reasons:[],signals:{}},evidence:{},groups:{胸:{group:'胸',weeklySets:10,max:20,min:10,fixedToday:3,optional:[]},背:{group:'背',weeklySets:18,max:20,min:10,fixedToday:0,optional:[{id:'b',target:5}]}},notes:[]};
 const draft={exercises:[{id:'c',fixed:true,sets:3,weight:40,include:true},{id:'b',fixed:false,sets:5,weight:20,include:true}]};
 applyDayScience(draft,science,plan,{now:NOW});
 assert.equal(draft.exercises[0].sets,3);
 assert.equal(draft.exercises[1].sets,2);
 assert.ok(draft.notes.some(note=>/背本周 18 组/.test(note)));
});
