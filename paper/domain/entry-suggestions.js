import {evaluateAmountExpression,amountSaveValue} from './amount.js';
import {code,extras} from './ledger.js';

// Reuse the OCR/history scorer. Suggestions only change the selected draft field on a tap.
export function entrySuggestions(state,draft,predictor=globalThis.StarLedgerHistoryPredictor){
 const empty={categories:[],fields:{}};
 if(!draft||!predictor||!['支出','收入'].includes(draft.type))return empty;
 const pure=amountSaveValue(draft.amount||''),result=pure.ok?pure:evaluateAmountExpression(draft.amount||'');
 const input={...draft,amount:result.ok&&result.value>0?result.value:''};
 if(!input.amount&&!String(input.merchant||'').trim()&&!String(input.note||'').trim())return empty;
 const history=state.rows.filter(r=>r.id!==draft.id&&r.type===draft.type&&code(r.currency)===code(draft.currency)&&!r.deleted_at&&!r.is_deleted&&!extras(r)._starDeleted&&Number(r.amount)>0);
 const categories=predictor.predict(input,history,3);
 const fields={};
 for(const field of ['account','merchant','book','note','tags']){
  const groups=new Map();
  for(const row of history){
   const value=String(row[field]||'').trim();
   if(!value||value===String(draft[field]||'').trim())continue;
   if(field==='account'&&(!Object.hasOwn(state.prefs.accountProfiles,value)||state.prefs.accountProfiles[value].hidden))continue;
   if(field==='book'&&(!state.prefs.books.includes(value)||state.prefs.bookProfiles?.[value]?.hidden))continue;
   const match=predictor._test.scoreRow({...input,[field]:''},row);
   const score=match.score+(row.category===draft.category?1:0)+(row.subcategory===draft.subcategory?.trim()?1:0);
   const group=groups.get(value)||{value,scores:[]};group.scores.push(score);groups.set(value,group);
  }
  fields[field]=[...groups.values()].map(g=>{g.scores.sort((a,b)=>b-a);const top=g.scores.slice(0,4);return {value:g.value,support:g.scores.length,score:top.reduce((s,n)=>s+n,0)/top.length+Math.min(1.4,Math.log1p(g.scores.length)*.5)}}).sort((a,b)=>b.score-a.score||b.support-a.support||a.value.localeCompare(b.value,'zh-CN')).slice(0,3);
 }
 return {categories,fields};
}
