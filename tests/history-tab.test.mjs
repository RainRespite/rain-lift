import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,start,record,finish} from '../dist/data.js';
import {createAppHarness} from './helpers/app-harness.mjs';

test('history keeps only the by-session grouping and defaults to it',()=>{
 const d=initial();start(d,d.plans[0].id);record(d,d.active.movements[0].id,8,32.5);finish(d);
 const app=createAppHarness(d);
 app.action('nav',{view:'history'});
 assert.doesNotMatch(app.html,/按动作/);
 assert.match(app.html,/data-tab="session"/);
 assert.match(app.html,/按训练/);
 assert.match(app.html,/history-session/);
 assert.match(app.html,/32.5/);
 app.action('history-tab',{tab:'deleted'});
 assert.match(app.html,/最近删除/);
 assert.doesNotMatch(app.html,/按动作/);
});
