import {test} from 'node:test';
import assert from 'node:assert/strict';
import {referenceRate} from '../paper/domain/fx.js';
import {recordFromDraft} from '../paper/domain/ledger.js';
import {fixture} from '../paper/domain/fixture.js';
const today=new Date('2026-12-09T12:00:00');
test('historical FX selects the last available day, excludes future/invalid/wrong pair rates',async()=>{
 const fx=await referenceRate('USD','2026-11-29',{today,fetcher:async url=>{assert.match(url,/from=2026-11-19&to=2026-11-29&base=usd&quotes=cny/);return {ok:true,json:async()=>[
 {base:'USD',quote:'CNY',date:'2026-11-30',rate:9},{base:'EUR',quote:'CNY',date:'2026-11-29',rate:8},{base:'USD',quote:'CNY',date:'2026-11-28',rate:-1},{base:'USD',quote:'CNY',date:'2026-11-27',rate:7.1},{base:'USD',quote:'CNY',date:'2026-11-26',rate:7}]}}});
 assert.deepEqual(fx,{rate:7.1,date:'2026-11-27',source:'Frankfurter',quote:'CNY'});
 const state=fixture(),row=state.rows.find(r=>r.type==='支出'),d={...row,currency:'USD',fxRate:'7.1',fxMeta:fx};
 const saved=recordFromDraft(state,d,row);assert.deepEqual(JSON.parse(saved.extras).fx,fx);
 d.fxRate='7.2';assert.equal(JSON.parse(recordFromDraft(state,d,row).extras).fx.source,'manual');
});
test('unsupported currency, future dates, HTTP failures and timeouts leave a usable manual fallback',async()=>{
 await assert.rejects(referenceRate('USD','2027-01-01',{today}),/未来/);
 await assert.rejects(referenceRate('USD','2026-02-30',{today}),/无效/);
 await assert.rejects(referenceRate('MOP','2026-11-29',{today,fetcher:async()=>({ok:true,json:async()=>[]})}),/暂无/);
 await assert.rejects(referenceRate('USD','2026-11-29',{today,fetcher:async()=>({ok:false})}),/暂不可用/);
 await assert.rejects(referenceRate('USD','2026-11-29',{today,timeout:5,fetcher:async(_,o)=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Object.assign(Error(),{name:'AbortError'}))))}),/超时/);
});
