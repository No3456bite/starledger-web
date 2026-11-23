import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {entrySuggestions} from '../paper/domain/entry-suggestions.js';
const sandbox={window:{}};vm.runInNewContext(readFileSync('paper/domain/history-predictor.js','utf8'),sandbox);
const predictor=sandbox.window.StarLedgerHistoryPredictor;
const bill=(id,amount,extra={})=>({id,type:'支出',amount,currency:'人民币',category:'交通',subcategory:'公交',account:'公交卡',merchant:'市公交',book:'通勤',note:'上班',tags:'日常',date:'2026-11-20 08:00:00',...extra});
const state={prefs:{accountProfiles:{公交卡:{},银行卡:{},隐藏:{hidden:true}},books:['通勤'],bookProfiles:{}},rows:[bill('a',2),bill('b',2),bill('c',3000,{category:'住房',subcategory:'房租',account:'银行卡',merchant:'房东'})]};
const draft={type:'支出',amount:'2',currency:'CNY',category:'其他',subcategory:'日常',account:'银行卡'};
test('amount and arithmetic restore category and all field suggestions without mutating data',()=>{
 const before=JSON.stringify({state,draft});
 for(const amount of ['2','1+1']){const result=entrySuggestions(state,{...draft,amount},predictor);assert.equal(result.categories[0].subcategory,'公交');for(const [f,v] of Object.entries({account:'公交卡',merchant:'市公交',book:'通勤',note:'上班',tags:'日常'}))assert.equal(result.fields[f][0].value,v)}
 assert.equal(JSON.stringify({state,draft}),before);
 assert.equal(entrySuggestions(state,{...draft,amount:'3000'},predictor).categories[0].category,'住房');
});
test('exclude current bill, deleted rows, other types/currencies and unavailable accounts/books',()=>{
 const rows=[bill('self',2),bill('deleted',2,{extras:'{"_starDeleted":true}'}),bill('income',2,{type:'收入'}),bill('usd',2,{currency:'USD'})];
 assert.equal(entrySuggestions({...state,rows},{...draft,id:'self'},predictor).categories.length,0);
 const r=entrySuggestions({...state,rows:[bill('hidden',2,{account:'隐藏',book:'不存在'})]},draft,predictor);
 assert.equal(r.fields.account.length,0);assert.equal(r.fields.book.length,0);
});
test('blank drafts and transfer/loan types have no irrelevant guesses; text works without amount',()=>{
 for(const d of [{...draft,amount:''},{...draft,type:'转账'},{...draft,type:'借贷'}])assert.equal(entrySuggestions(state,d,predictor).categories.length,0);
 assert.equal(entrySuggestions(state,{...draft,amount:'',merchant:'市公交'},predictor).categories[0].subcategory,'公交');
});
