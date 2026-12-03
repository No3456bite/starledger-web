import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync('paper/domain/recognizer.js','utf8'),sandbox={window:{},console};
vm.runInNewContext(source,sandbox);
const recognize=text=>sandbox.window.StarLedgerRecognizer.recognize(text,{accounts:['微信零钱','支付宝'],now:'2026-11-16 10:55:00'});
// Transcribed from the supplied screenshot. Order/transaction IDs are synthetic.
const receipt=readFileSync('paper-tests/fixtures/wechat-pinduoduo.txt','utf8');
test('WeChat merchant-profile receipt uses the card merchant, never the product order ID',()=>{
 for(const raw of [receipt,receipt.replace('商品 商户单号','商品\n商户单号'),receipt.replaceAll('支付方式 零钱','支付方式\n零钱'),receipt.replace('-3.80','－3. 80'),receipt.replace('-3.80','— 3．80')]){
  const r=recognize(raw);assert.equal(r.records.length,1);assert.equal(r.type.value,'支出');assert.equal(r.amount.value,3.8);assert.equal(r.merchant.value,'拼多多');assert.equal(r.account.value,'微信零钱');assert.equal(r.date.value,'2026-11-16 10:50:14');
 }
});
test('order identifiers and payment provider never become fallback merchants',()=>{
 const r=recognize(receipt.replace(/拼多多\n/g,''));assert.equal(r.merchant.value,'');assert.equal(r.amount.value,3.8);
 const explicit=recognize(receipt+'\n商户名称 某某便利店');assert.equal(explicit.merchant.value,'某某便利店');
 assert.equal(readFileSync('recognizer.js','utf8'),source,'legacy and production parser copies stay aligned');
});

const batteries=readFileSync('paper-tests/fixtures/alipay-batteries.txt','utf8');
const parse=(text,context={})=>sandbox.window.StarLedgerRecognizer.recognize(text,{accounts:['余额宝'],...context});
const categories={支出:{购物:['日用品'],餐饮:['正餐']}};
test('column-flattened Alipay description fills notes and existing category path',()=>{
 const r=parse(batteries,{categories});
 assert.equal(r.note.value,'20.99元40粒包邮小米原装7号碱性电池');
 assert.equal(r.amount.value,20.99);assert.equal(r.account.value,'余额宝');
 assert.equal(r.date.value,'2026-12-03 20:27:17');assert.equal(r.type.value,'支出');
 assert.equal(r.category.value,'购物');assert.equal(r.subcategory.value,'日用品');
 assert.equal(r.records[0].note.value,r.note.value);
 assert.notEqual(r.merchant.value,'支付奖励');
});
test('inline and adjacent descriptions fill notes; identifiers, labels and rewards do not',()=>{
 for(const text of ['商品说明：小米7号碱性电池','商品说明\n小米7号碱性电池','交易说明: 小米7号碱性电池']){
  assert.equal(parse('支付成功\n-20.99\n'+text,{categories}).note.value,'小米7号碱性电池');
 }
 for(const text of ['商品\n商户单号\nXP2026111600000000000000000001','商品说明\n支付奖励\n立即领取3积分','商家名称: 咖啡店\n支付成功\n-20.99'])assert.equal(parse(text).note.value,'');
});
test('description uses learned custom paths and beats unrelated same-price history',()=>{
 const old={type:'支出',currency:'CNY',amount:'20.99',account:'余额宝',category:'餐饮',subcategory:'正餐',merchant:'闲鱼',note:'午饭'};
 const learned={...old,amount:'10',category:'家庭开支',subcategory:'耗材',note:'碱性电池'};
 const r=parse(batteries,{history:[old,learned,learned]});
 assert.equal(r.category.value,'家庭开支');assert.equal(r.subcategory.value,'耗材');
 const unrelated=parse(batteries,{history:[old]});assert.equal(unrelated.category.value,'');
});
test('never invent or arbitrarily choose ambiguous category paths',()=>{
 assert.equal(parse(batteries).category.value,'');
 assert.equal(parse(batteries,{categories:{支出:{家庭:['日用品'],购物:['日用品']}}}).category.value,'');
 const deleted={type:'支出',amount:'10',category:'旧类',subcategory:'旧小类',note:'碱性电池',deleted_at:'2026-01-01'};
 assert.equal(parse(batteries,{history:[deleted]}).category.value,'');
 const conflicting=[{...deleted,deleted_at:'',category:'A'},{...deleted,deleted_at:'',category:'B'}];
 assert.equal(parse(batteries,{history:conflicting}).category.value,'');
});
test('shared history predictor receives the extracted description for remaining suggestions',()=>{
 let input;
 sandbox.window.StarLedgerHistoryPredictor={predict(draft){input=draft;return []}};
 try{parse(batteries);assert.equal(input.note,'20.99元40粒包邮小米原装7号碱性电池')}
 finally{delete sandbox.window.StarLedgerHistoryPredictor}
});

test('free-form remarks and descriptions work without any product keyword', () => {
 const prefix = '支付成功\n-20.99\n';
 for (const [text, value] of [
  ['备注：给小陈的生日礼物\n商品说明：原木相框', '给小陈的生日礼物'],
  ['商品名称:\n热缩片 手工套装', '热缩片 手工套装'],
  ['摘要：周三排练室租金', '周三排练室租金'],
  ['商品说明\n支付奖励\n支付成功\n2026-12-03 20:27:17\n余额宝＞\n工作室手工课\n更多～', '工作室手工课'],
  ['商品名称：手账贴纸', '手账贴纸']
 ]) assert.equal(parse(prefix + text).note.value, value);
 assert.equal(parse(prefix + '商品说明\n支付奖励\n2026-12-03 20:27:17\n余额宝＞\n立即领取3积分').note.value, '');
});

test('clear OCR category paths and description matches beat conflicting history', () => {
 const wrong = {type:'支出', currency:'CNY', amount:'20.99', category:'餐饮', subcategory:'正餐', note:'碱性电池'};
 const context = {categories, history:[wrong, wrong], merchants:['店铺旧名']};
 const r = parse(batteries, context);
 assert.equal(r.category.value, '购物');
 assert.equal(r.subcategory.value, '日用品');
 assert.equal(r.category.source, 'description-category');
 const payment = '支付成功\n-20.99\n商家名称：店铺新名\n商品说明：碱性电池\n交易分类：餐饮 / 正餐\n备注：从店铺旧名搬来的商品';
 const explicit = parse(payment, context);
 assert.equal(explicit.note.value, '从店铺旧名搬来的商品');
 assert.equal(explicit.merchant.value, '店铺新名');
 assert.equal(explicit.category.source, 'ocr-category');
 assert.equal(explicit.subcategory.value, '正餐');
 assert.equal(parse(batteries,{categories:{支出:{购物:['日用百货']}}}).category.source, 'ocr-category');
});
