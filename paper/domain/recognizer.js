// StarLedger browser recognizer v1.0.0-rc15
// Derived from the archived deterministic Scriptable recognizer.
// Pure local parser: no network access, no ledger writes.
(function(global){
'use strict';
// StarLedgerRecognizer v1.0.0-rc15
// Local deterministic OCR-text parser for common Chinese payment screenshots.
// Input: OCR text string. Output: structured suggestion only; never writes ledger data.
const META={project:'StarLedgerRecognizer',version:'1.0.0-rc15',schema:3};

const VERSION='1.0.0-rc15';
const MAX_TEXT=32000;
const MONEY_RE=/([+\-−]?)\s*(?:(¥|￥|RMB|CNY)\s*)?(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)/gi;
const MONEY_HINT=/金额|实付|实收|支付|付款|收款|到账|合计|总计|共计|原价|原金额|商品金额|订单金额|应付|优惠|红包抵扣|红包优惠|红包金额|立减|折扣|抵扣|减免|券|手续费|服务费|配送费|运费|退款|退回/i;
const IGNORE_NUMBER_HINT=/余额|剩余|积分|额度|订单号|订单编号|交易单号|商户单号|流水号|凭证号|手机号|卡号|尾号|会员号/i;

function clamp01(n){return Math.max(0,Math.min(1,Number(n)||0))}
function round2(n){let x=Math.round((Number(n)+Math.sign(Number(n)||1)*Number.EPSILON)*100)/100;return Object.is(x,-0)?0:x}
function cleanText(source){return String(source||'').slice(0,MAX_TEXT).replace(/\u00a0/g,' ').replace(/[｜]/g,'|').replace(/[：]/g,':')}
function linesOf(source){return cleanText(source).split(/[\r\n]+/).map(x=>{
 let line=x.replace(/\s+/g,' ').trim();
 // iOS Vision may split the decimal or substitute a full-width dash in the
 // large signed amount. Normalize only standalone money, never IDs or dates.
 return line.replace(/^([+\-−—–－])\s*([¥￥]?)\s*(\d{1,9})\s*[.．]\s*(\d{2})\s*(元)?$/,(_,sign,currency,whole,cents,unit)=>(sign==='+'?'+':'-')+currency+whole+'.'+cents+(unit||''))
}).filter(Boolean)}
function compact(s){return String(s||'').toLowerCase().replace(/[\s:_：·•|｜()（）\[\]【】]/g,'')}
function field(value,confidence,source,evidence=[]){return {value:value??'',confidence:clamp01(confidence),source:source||'',evidence:[...evidence]}}
function uniquePush(list,value){if(value&&!list.includes(value))list.push(value)}
function lineNeighborhood(lines,i,radius=1){return lines.slice(Math.max(0,i-radius),Math.min(lines.length,i+radius+1)).join(' ')}
function normalizeMoney(v){let n=Number(String(v||'').replace(/,/g,'').replace('−','-'));return Number.isFinite(n)?n:null}
function moneyClose(a,b,tol=.011){return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tol}
function labelValue(line,re){let m=String(line||'').match(re);return m?String(m[1]||'').trim():''}
function nextValue(lines,i){for(let j=i+1;j<Math.min(lines.length,i+3);j++){let v=lines[j].trim();if(v&&!/^(?:详情|更多|完成|返回)$/.test(v))return v}return ''}

function detectPlatform(text,lines,evidence){
 const defs=[
  {value:'微信',keys:[['微信支付账单',9],['微信支付',7],['微信转账',8],['已存入零钱通',8],['已存入零钱',7],['交易单号',4.5],['商户单号',2.5],['零钱通',2.5],['微信零钱',2.5],['零钱',1.4],['微信',1.2]]},
  {value:'支付宝',keys:[['支付宝交易号',8],['支付宝',7],['订单号',4],['花呗',2.5],['余额宝',2.5],['蚂蚁',1.5],['账单详情',1]]},
  {value:'云闪付',keys:[['云闪付',9],['中国银联',7],['订单编号',5],['银联',3],['交易卡',2.5],['付款卡',2.5],['银联云闪付',8]]}
 ];
 let scores={};
 for(let d of defs){let score=0,hits=[];for(let [k,w] of d.keys)if(text.includes(k)){score+=w;hits.push(k)}scores[d.value]={score,hits}}
 let ranked=Object.entries(scores).sort((a,b)=>b[1].score-a[1].score),top=ranked[0],second=ranked[1];
 if(!top||top[1].score<3)return field('',.15,'platform-keywords');
 let gap=top[1].score-(second?.[1]?.score||0),confidence=clamp01(.35+Math.min(top[1].score,12)*.045+Math.min(gap,8)*.025);
 evidence.push('平台特征：'+top[0]+' ← '+top[1].hits.join('、'));
 return {...field(top[0],confidence,'platform-keywords',top[1].hits),scores:Object.fromEntries(Object.entries(scores).map(([k,v])=>[k,round2(v.score)]))}
}

function detectType(text,evidence){
 const income=[
  ['收款成功',8],['已收款',7],['收款金额',6],['到账金额',6],['已到账',5],['收钱到账',5],['收入',2.5],
  ['退款成功',6],['退款金额',5],['已退款',4],
  // WeChat received-red-packet pages use these phrases instead of “收款成功”.
  ['已存入零钱',9],['收款时间',7],['微信红包',2.8],['来自',1.2]
 ];
 const expense=[['付款成功',8],['支付成功',8],['已付款',6],['已支付',6],['付款金额',6],['支付金额',6],['支出',2.5],['扣款成功',6]];
 let inc=0,exp=0,ih=[],eh=[];
 for(let [k,w] of income)if(text.includes(k)){inc+=w;ih.push(k)}
 for(let [k,w] of expense)if(text.includes(k)){exp+=w;eh.push(k)}
 // A prominent standalone signed amount is meaningful on WeChat detail pages:
 // +52.00 normally means money received; −78.70 means money paid.
 if(/(?:^|\n)\s*\+\s*(?:[¥￥]\s*)?\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?\s*(?:$|\n)/m.test(text)){inc+=6;ih.push('显式正号金额')}
 if(/(?:^|\n)\s*[−-]\s*(?:[¥￥]\s*)?\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?\s*(?:$|\n)/m.test(text)){exp+=4.5;eh.push('显式负号金额')}
 let value=inc>exp?'收入':'支出',top=Math.max(inc,exp),gap=Math.abs(inc-exp);
 let confidence=top?clamp01(.52+top/24+gap/25):.46;
 if(inc&&exp)confidence=Math.max(.45,confidence-.12);
 if(top)evidence.push('收支判断：'+value+' ← '+(value==='收入'?ih:eh).join('、'));
 return {...field(value,confidence,'transaction-keywords',value==='收入'?ih:eh),scores:{收入:round2(inc),支出:round2(exp)}}
}

function moneyRole(context){
 const rules=[
  ['refund',/(?:退款金额|退款成功|已退款|退回金额|退款)/,115],
  ['final',/(?:实付金额|实际支付|实付|支付金额|付款金额|交易金额|本次付款|实际付款|实际收款|实收金额|收款金额|到账金额|实际到账)/,112],
  ['discount',/(?:优惠金额|优惠|红包抵扣|红包优惠|红包金额|立减|折扣|抵扣|减免|优惠券|券抵扣)/,101],
  ['fee',/(?:手续费|服务费|配送费|运费|附加费|技术服务费)/,96],
  ['original',/(?:原金额|原价|商品金额|订单金额|应付金额|应付|小计|原订单金额|原始金额)/,91],
  ['final',/(?:合计|总计|共计|应收金额)/,80],
  ['final',/(?:^|[\s:：])金额(?:[\s:：]|$)/,68]
 ];
 for(let r of rules)if(r[1].test(context))return {role:r[0],score:r[2],keyword:(context.match(r[1])||[])[0]||''};
 if(/余额|剩余|积分|额度/.test(context))return {role:'ignored',score:-100,keyword:'余额/积分/额度'};
 return {role:'unknown',score:0,keyword:''}
}
function matchInsideDate(line,index,length){
 let spans=[];for(let re of [/(?:20\d{2})[年\/.\-]\d{1,2}[月\/.\-]\d{1,2}日?/g,/\b\d{1,2}:\d{2}(?::\d{2})?\b/g])for(let m of line.matchAll(re))spans.push([m.index,m.index+m[0].length]);
 return spans.some(([a,b])=>index<b&&index+length>a)
}
function amountCandidates(lines){
 let out=[],seen=new Set();
 for(let i=0;i<lines.length;i++){
  let line=lines[i],ctx=lineNeighborhood(lines,i,1),prevCtx=(lines[i-1]||'')+' '+line,nextCtx=line+' '+(lines[i+1]||''),directRole=moneyRole(line),prevRole=moneyRole(prevCtx),nextRole=moneyRole(nextCtx),role=directRole.role!=='unknown'?directRole:prevRole.role!=='unknown'?prevRole:nextRole,hasHint=MONEY_HINT.test(line)||MONEY_HINT.test(prevCtx)||MONEY_HINT.test(nextCtx),ignoreHint=IGNORE_NUMBER_HINT.test(line)&&!MONEY_HINT.test(line);
  MONEY_RE.lastIndex=0;let m;
  while((m=MONEY_RE.exec(line))){
   let before=line[m.index-1]||'',after=line[m.index+m[0].length]||'';
   if(/\d/.test(before)||/\d/.test(after))continue;
   if(matchInsideDate(line,m.index,m[0].length))continue;
   let sign=m[1]==='-'||m[1]==='−'?-1:1,n=normalizeMoney(m[3]);if(n===null||n>1e8)continue;n*=sign;
   let hasCurrency=!!m[2],hasDecimal=/\./.test(m[3]);
   if(!hasCurrency&&!hasDecimal&&!hasHint)continue;
   if(ignoreHint&&!hasCurrency)continue;
   // Long integer IDs are not money unless explicitly labelled as an amount.
   if(!hasHint&&!hasCurrency&&!hasDecimal&&String(m[3]).replace(/,/g,'').length>=6)continue;
   let explicitSigned=/^[+−-]\s*(?:(?:¥|￥|RMB|CNY)\s*)?\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?$/i.test(line.trim());
   // On WeChat detail pages the large signed amount itself is the final amount.
   // Do this before neighbourhood keywords such as “微信红包” can misclassify it as a discount.
   if(explicitSigned&&hasDecimal){role={role:'final',score:108,keyword:sign<0?'显式负号金额':'显式正号金额'}}
   let score=role.score;
   if(hasCurrency)score+=18;if(hasDecimal)score+=7;
   let early=i<Math.max(10,Math.ceil(lines.length*.36));
   if(early)score+=8;
   if(explicitSigned&&early)score+=18;
   // Legacy fallback for non-isolated negative amounts.
   if(sign<0&&hasDecimal&&early&&!explicitSigned)score+=24;
   if(line.length<=18)score+=4;
   if(role.role==='unknown'&&IGNORE_NUMBER_HINT.test(ctx))score-=35;
   let key=i+'|'+n+'|'+role.role;if(seen.has(key))continue;seen.add(key);
   out.push({value:Math.abs(n),signedValue:n,role:role.role,score,line:i,text:line,context:ctx,currency:hasCurrency?'CNY':'',keyword:role.keyword,raw:m[0]});
  }
 }
 return out.sort((a,b)=>b.score-a.score||a.line-b.line)
}
function bestRole(candidates,role){return candidates.filter(x=>x.role===role).sort((a,b)=>b.score-a.score||a.line-b.line)[0]||null}
function detectAmounts(lines,evidence,warnings){
 let candidates=amountCandidates(lines),best={final:bestRole(candidates,'final'),original:bestRole(candidates,'original'),discount:bestRole(candidates,'discount'),fee:bestRole(candidates,'fee'),refund:bestRole(candidates,'refund')};
 let final=best.final,mathValidated=false;
 // If no explicit final exists, a prominent standalone currency amount is usually the displayed payment amount.
 if(!final){
  let standalone=candidates.find(x=>x.role==='unknown'&&(x.score>=22||(x.signedValue<0&&x.score>=18)));
  if(!standalone){let bare=candidates.filter(x=>x.role==='unknown'&&x.score>=15);if(bare.length===1)standalone=bare[0]}
  if(standalone){final={...standalone,role:'final',score:standalone.score+18,inferredRole:true};evidence.push('主金额候选：显著金额 '+standalone.raw+' → '+standalone.value)}
 }
 // Arithmetic validation: original - discount + fee = final.
 if(final&&best.original){let discount=best.discount?.value||0,fee=best.fee?.value||0,expected=round2(best.original.value-discount+fee);if(moneyClose(expected,final.value)){
  mathValidated=true;final.score+=25;best.original.score+=15;if(best.discount)best.discount.score+=15;if(best.fee)best.fee.score+=15;
  evidence.push('金额校验：'+best.original.value+(discount?' - '+discount:'')+(fee?' + '+fee:'')+' = '+final.value);
 }}
 // Safe inference only when original plus at least one adjustment exists.
 if(!final&&best.original&&(best.discount||best.fee)){
  let inferred=round2(best.original.value-(best.discount?.value||0)+(best.fee?.value||0));
  if(inferred>=0){final={value:inferred,role:'final',score:62,line:-1,text:'',context:'',keyword:'数学推算',inferred:true};warnings.push('最终金额由原金额与优惠/费用推算，请人工核对');evidence.push('推算最终金额：'+inferred)}
 }
 if(!final&&best.refund){final={...best.refund,role:'final',score:best.refund.score-4};evidence.push('主金额采用退款金额：'+best.refund.value)}
 let topUnknown=candidates.filter(x=>x.role==='unknown').slice(0,3);
 if(final){let rivals=candidates.filter(x=>x!==final&&x.value!==final.value&&x.score>=final.score-10&&['final','unknown'].includes(x.role));if(rivals.length)warnings.push('检测到多个接近的主金额候选，请核对金额')}
 let confidence=final?clamp01(.46+Math.max(0,final.score)/190+(mathValidated?.17:0)-(final.inferred?.12:0)):0;
 if(final)evidence.push('主金额：'+final.value+(final.keyword?' ← '+final.keyword:''));
 let simple=x=>x?x.value:null;
 return {
  amount:field(final?round2(final.value):'',confidence,final?.inferred?'arithmetic-inference':'amount-ranking',final?[final.text].filter(Boolean):[]),
  amounts:{final:simple(final),original:simple(best.original),discount:simple(best.discount),fee:simple(best.fee),refund:simple(best.refund),mathValidated,candidates:candidates.slice(0,16).map(x=>({value:round2(x.value),role:x.role,score:round2(x.score),line:x.line,text:x.text,keyword:x.keyword||''}))},
  topUnknown
 }
}

function detectDate(lines,context,evidence){
 let nowRaw=String(context?.now||''),now=new Date(nowRaw.replace(' ','T'));if(!Number.isFinite(now.getTime()))now=new Date();
 let candidates=[];
 const patterns=[
  /(20\d{2})[年\/.\-](\d{1,2})[月\/.\-](\d{1,2})日?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/,
  /(20\d{2})[年\/.\-](\d{1,2})[月\/.\-](\d{1,2})日?/
 ];
 for(let i=0;i<lines.length;i++){
  let line=lines[i],ctx=lineNeighborhood(lines,i,1),labelScore=/(支付时间|付款时间|交易时间|创建时间|收款时间|到账时间|退款时间|时间|日期)/.test(ctx)?30:0;
  let m=line.match(patterns[0]);if(m){candidates.push({value:`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')} ${m[4].padStart(2,'0')}:${m[5]}:${(m[6]||'00').padStart(2,'0')}`,score:80+labelScore,line:i,text:line});continue}
  m=line.match(patterns[1]);if(m){candidates.push({value:`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')} 00:00:00`,score:48+labelScore,line:i,text:line});continue}
  m=line.match(/(?:^|\s)(\d{1,2})[月\/.\-](\d{1,2})日?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/);if(m){let y=now.getFullYear();candidates.push({value:`${y}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')} ${m[3].padStart(2,'0')}:${m[4]}:${(m[5]||'00').padStart(2,'0')}`,score:55+labelScore,line:i,text:line})}
 }
 candidates.sort((a,b)=>b.score-a.score||a.line-b.line);let best=candidates[0];
 if(best){evidence.push('交易时间：'+best.value);return field(best.value,clamp01(.56+best.score/170),'ocr-date',[best.text])}
 let fallback=nowRaw||`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:00`;
 return field(fallback,.2,'fallback-now')
}

const OCR_NOTE_LABEL = /^(?:付款备注|支付备注|交易备注|用户备注|备注)(?:\s*:\s*|\s+|$)(.*)$/;
const OCR_DESCRIPTION_LABEL = /^(?:商品说明|商品名称|商品详情|交易说明|交易描述|付款说明|转账说明|订单描述|摘要|用途|商品)(?:\s*:\s*|\s+|$)(.*)$/;
const OCR_DETAIL_BOUNDARY = /^(?:账单管理|交易服务|账单服务|更多[～~…]*)$/;
const OCR_OTHER_FIELD = /^(?:当前状态|(?:支付|付款|交易|退款|收款|到账|创建)时间|(?:支付|付款|收款|退款|到账)方式|交易金额|支付奖励|账单分类|分类|标签|计入收支|(?:商户|商家)(?:全称|名称)|收款方|交易对方|订单编号|(?:交易|商户|订单|支付)单号|订单号|收单机构)(?=$|[:\s])/;
const OCR_CHROME = /^(?:请选择|添加(?:备注)?|未填写|暂无备注|无备注|无|全部账单|账单详情|交易详情|支付成功|付款成功|收款成功|余额宝|花呗|(?:微信)?零钱(?:通)?|查看往来记录)$/;
const OCR_TIMESTAMP = /^20\d{2}[-年/]\d{1,2}[-月/]\d{1,2}/;
const OCR_REWARD = /(?:立即领取|点击领取|已解锁|去兑换|开通记账本|领取\s*\d+\s*积分).*$/;

function cleanDescription(value) {
 const text = String(value || '').replace(OCR_REWARD, '').trim()
  .replace(/^[：:\s]+|[>＞›～~]+$/g, '').trim();
 if (!/\p{L}/u.test(text) || OCR_NOTE_LABEL.test(text) || OCR_DESCRIPTION_LABEL.test(text)
     || OCR_DETAIL_BOUNDARY.test(text) || OCR_OTHER_FIELD.test(text) || OCR_CHROME.test(text)
     || OCR_TIMESTAMP.test(text) || /^(?:[\p{L}\d-]*\d{8,}[\p{L}\d-]*|[A-Z]{2,}[\d-]{5,})$/iu.test(text)) return '';
 return text.slice(0, 500);
}

function findDescription(lines, label) {
 for (const [i, line] of lines.entries()) {
  const match = line.match(label);
  if (!match) continue;
  // Only use the next line for a bare label. An inline placeholder or ID
  // should never cause the following field to be captured.
  const value = cleanDescription(match[1] || lines[i + 1]);
  if (value) return {value, line};
 }
 return null;
}

function detectDescription(lines, context, evidence) {
 const remark = findDescription(lines, OCR_NOTE_LABEL);
 if (remark) {
  evidence.push('OCR 备注：' + remark.value);
  return field(remark.value, .96, 'ocr-note', [remark.line, remark.value]);
 }
 const description = findDescription(lines, OCR_DESCRIPTION_LABEL);
 if (description) {
  evidence.push('商品说明：' + description.value);
  return field(description.value, .9, 'ocr-description', [description.line, description.value]);
 }

 // A flattened detail card can emit labels first, then timestamp, payment
 // method and description in value order. Limit fallback to that region.
 const labelIndex = lines.findIndex(line => OCR_DESCRIPTION_LABEL.test(line));
 if (labelIndex < 0) return field('', 0, 'ocr-description');
 const afterLabel = lines.slice(labelIndex + 1);
 const boundary = afterLabel.findIndex(line => OCR_DETAIL_BOUNDARY.test(line));
 const detail = boundary < 0 ? afterLabel : afterLabel.slice(0, boundary);
 const timeIndex = detail.findIndex(line => OCR_TIMESTAMP.test(line));
 if (timeIndex < 0) return field('', 0, 'ocr-description');
 const values = detail.slice(timeIndex + 1);
 const payment = values[0]?.replace(/[>＞›]+$/, '').trim();
 const isPayment = /^(?:余额宝|花呗|(?:微信)?零钱(?:通)?|支付宝余额|账户余额)$/.test(payment)
  || BANK_ALIASES.some(([, aliases]) => aliases.some(bank => payment?.startsWith(bank)))
  || (Array.isArray(context.accounts) && context.accounts.some(account => payment && payment === (account?.name || account)));
 const positioned = isPayment ? cleanDescription(values[1]) : '';
 const candidates = values.map(cleanDescription).filter(line =>
  /(?:\d+(?:\.\d+)?\s*(?:元|粒|包|件|号|瓶|盒|袋|个)|包邮)/.test(line));
 const unique = positioned ? [positioned] : [...new Set(candidates)];
 if (unique.length === 1) {
  evidence.push('分栏商品说明：' + unique[0]);
  return field(unique[0], .78, 'ocr-description-column', unique);
 }
 return field('', 0, 'ocr-description');
}

function existingCategoryPaths(type, context, history) {
 const paths = new Map();
 const add = (category, subcategory) => {
  if (category && subcategory) paths.set(JSON.stringify([category, subcategory]), {category, subcategory});
 };
 for (const [category, subs] of Object.entries(context.categories?.[type] || {})) {
  for (const subcategory of subs) add(category, subcategory);
 }
 for (const row of history) {
  if (row.type === type) add(row.category, row.subcategory);
 }
 return [...paths.values()];
}

function explicitCategoryMatch(lines, paths) {
 const label = /^(?:账单分类|交易分类|分类)(?:\s*:\s*|\s+|$)(.*)$/;
 const matches = new Set();
 for (const [i, line] of lines.entries()) {
  const match = line.match(label);
  if (!match) continue;
  const values = match[1] ? [match[1]] : [lines[i + 1]];
  if (!match[1] && lines[i + 1] === '标签') {
   const columnValue = lines.slice(i + 2, i + 6).find(value => !/^(?:已解锁|开通记账本)/.test(value));
   if (/[>＞›]$/.test(columnValue || '')) values.push(columnValue);
  }
  for (const value of values.filter(Boolean)) {
   const names = value.replace(/[>＞›]+$/, '').trim().split(/\s*(?:\/|／|>|＞|→|·| - )\s*/).map(compact);
   for (const path of paths) {
    const parent = compact(path.category), child = compact(path.subcategory);
    if (names.length === 2 ? names[0] === parent && names[1] === child : names[0] === child || names[0] === parent) matches.add(path);
   }
  }
 }
 return matches.size === 1 ? [...matches][0] : null;
}

// OCR category fields and a unique description match have priority. History
// supplies a category only when the OCR has no clear existing path.
function classifyDescription(lines, note, type, context, evidence) {
 if (!['支出', '收入'].includes(type)) return null;
 const history = historyRows(context).filter(row => !row.currency || /^(?:人民币|CNY)$/i.test(row.currency));
 const paths = existingCategoryPaths(type, context, history);
 const result = (path, confidence, source, detail) => ({
  category: field(path.category, confidence, source, [detail]),
  subcategory: field(path.subcategory, confidence, source, [detail])
 });
 const explicit = explicitCategoryMatch(lines, paths);
 if (explicit) {
  evidence.push('OCR 账单分类：' + explicit.category + ' / ' + explicit.subcategory);
  return result(explicit, .94, 'ocr-category', '账单分类');
 }
 if (!note) return null;

 const keywords = [
  ['电池', '日用', '日用品', '日用百货', '百货', '生活用品'],
  ['咖啡', '奶茶', '饮品'], ['早餐', '午餐', '晚餐', '正餐', '餐饮'],
  ['地铁', '公交', '公共交通'], ['打车', '出租车', '网约车'], ['药品', '买药', '医药']
 ];
 const value = compact(note);
 const ranked = paths.map(path => {
  const sub = compact(path.subcategory);
  const exact = sub.length >= 2 && value.includes(sub);
  const related = keywords.some(words => words.includes(sub) && words.some(word => value.includes(word)));
  return {path, score: exact ? 10 + sub.length : related ? 5 : 0};
 }).sort((a, b) => b.score - a.score);
 const best = ranked[0];
 if (best?.score && best.score > (ranked[1]?.score || 0)) {
  evidence.push('商品说明分类：' + best.path.category + ' / ' + best.path.subcategory);
  return result(best.path, .76, 'description-category', note);
 }

 const learned = categoryHistoryMatch(note, '', '', type, {history}, []);
 if (learned?.debug.topShare >= .7) {
  evidence.push('商品说明历史分类：' + learned.category.value + ' / ' + learned.subcategory.value);
  return learned;
 }
 return null;
}

function cleanMerchant(v){
 let s=String(v||'').replace(/^[：:\-—\s]+/,'').replace(/[>›]+$/,'').trim();
 if(!s||s.length>70||/^[-+¥￥\d.,\s]+$/.test(s))return '';
 // Payment identifiers and service chrome are not merchant names.
 if(/^(?:(?:商户单号|交易单号|订单号|订单编号)\s*[:：]?\s*)?[A-Za-z0-9-]*\d{12,}[A-Za-z0-9-]*$/.test(s)||/^(?:喜欢|小程序|服务|会员|交易服务|发起群收款|对订单有疑惑|拼着买才便宜)$/.test(s)||/^等?[\d.]+万人喜欢$/.test(s))return '';
 // OCR often returns the next *label* from a two-column detail page as if it
 // were the value. Never accept known UI/field labels as merchant names.
 if(/^(?:微信支付|支付宝|云闪付|中国银联|账单|账单详情|交易详情|支付成功|付款成功|收款成功|支付奖励|全部账单|当前状态|支付时间|交易时间|商品|商品说明|商户全称|商户名称|商家名称|收单机构|支付方式|付款方式|交易单号|商户单号|订单号|账单服务|联系商家|商家电话)$/.test(s))return '';
 return s.slice(0,60)
}
function merchantHistory(context){
 return (context?.merchants||context?.options?.merchants||[]).map(x=>typeof x==='string'?{name:x,count:0}:x).filter(x=>x&&x.name);
}
function merchantCompact(v){
 return compact(v).replace(/(?:有限责任公司|股份有限公司|有限公司|信息技术|网络科技|科技发展|电子商务|商贸|商业管理|支付科技|支付技术|公司)$/g,'');
}
function matchHistoricalMerchant(text,candidates,context){
 let history=merchantHistory(context),ct=compact(text),best=null;
 for(let item of history){
  let name=String(item.name||'').trim();if(name.length<2)continue;
  let hn=compact(name),core=merchantCompact(name),score=0,why='';
  if(hn&&ct.includes(hn)){score=112+Math.min(hn.length,12);why='OCR全文包含历史商家'}
  for(let c of candidates){
   let cv=compact(c.value),cc=merchantCompact(c.value);
   if(!cv)continue;
   if(cv===hn){score=Math.max(score,130);why='识别商家与历史商家完全一致'}
   else if(cv.includes(hn)||hn.includes(cv)){score=Math.max(score,122);why='识别商家与历史商家包含匹配'}
   else if(core&&cc&&(cc.includes(core)||core.includes(cc))){score=Math.max(score,116);why='商家主体名称匹配'}
  }
  score+=Math.min(Number(item.count)||0,20)*.25;
  if(!best||score>best.score)best={name,score,why,count:Number(item.count)||0}
 }
 return best&&best.score>=112?best:null
}
function detectMerchant(lines,platform,evidence,context={},hasDescription=false){
 const defs=[
  {re:/^(?:商户全称|商户名称|商家名称|收款方|交易对象|交易对方)\s*[:：]?\s*(.*)$/i,score:.96},
  {re:/^(?:商家|对方)\s*[:：]?\s*(.*)$/i,score:.9},
  ...(!hasDescription?[{re:/^(?:商品说明|商品)\s*[:：]?\s*(.*)$/i,score:.72}]:[])
 ];
 let candidates=[];
 for(let i=0;i<lines.length;i++)for(let d of defs){
  let m=lines[i].match(d.re);if(!m)continue;
  let direct=cleanMerchant(m[1]);
  if(direct)candidates.push({value:direct,confidence:d.score,line:i,text:lines[i]});
  // Only use the following OCR line when it isn't another field label.
  if(!direct){let next=cleanMerchant(nextValue(lines,i));if(next)candidates.push({value:next,confidence:d.score-.08,line:i,text:lines[i]+' → '+next})}
 }
 for(let i=0;i<lines.length;i++){
  let m=lines[i].match(/(?:向|给)\s*([^\s]{2,30})\s*(?:付款|支付|转账)/);
  if(m){let value=cleanMerchant(m[1]);if(value)candidates.push({value,confidence:.78,line:i,text:lines[i]})}
 }
 // WeChat embeds a payment detail card below a merchant profile. Its product
 // row may contain only a merchant order ID, while the actual merchant is
 // directly beneath the prominent signed amount (the Pinduoduo receipt case).
 if(platform==='微信'&&/交易详情|支付成功|付款成功/.test(lines.join(' '))){
  for(let i=0;i<lines.length-1;i++){
   if(!/^[+−-]\s*(?:[¥￥]\s*)?\d{1,9}(?:,\d{3})*\.\d{1,2}\s*(?:元)?$/.test(lines[i]))continue;
   let value=cleanMerchant(lines[i+1]);
   if(value&&!/^(?:当前状态|支付时间|交易时间|商品|收单机构|支付方式|付款方式|商户单号|交易单号)/.test(value)&&!/(?:财付通|支付科技有限公司)/.test(value))candidates.push({value,confidence:.86,line:i+1,text:lines[i]+' → '+value})
  }
 }
 candidates.sort((a,b)=>b.confidence-a.confidence||a.line-b.line);

 // History supplies a fallback when the OCR has no clear merchant.
 let best=candidates[0];
 let historical=(!best||best.confidence<.78)&&matchHistoricalMerchant(lines.join('\n'),candidates,context);
 if(historical){
  evidence.push('历史商家匹配：'+historical.name+' ← '+historical.why);
  return {...field(historical.name,.99,'merchant-history',[historical.why]),matchedHistory:true}
 }

 if(best)evidence.push('商家/对方：'+best.value);
 return best?{...field(best.value,best.confidence,'merchant-label',[best.text]),matchedHistory:false}:{...field('',0,'merchant-label'),matchedHistory:false}
}


const ACCOUNT_ALIAS_GROUPS=[
 ['微信钱包','微信零钱','零钱'],
 ['零钱通','微信零钱通']
];
function dynamicAliasGroups(accountAliases){
 let groups=ACCOUNT_ALIAS_GROUPS.map(g=>g.slice()),map=accountAliases&&typeof accountAliases==='object'?accountAliases:{};
 for(let [name,aliases] of Object.entries(map)){
  let group=[name,...(Array.isArray(aliases)?aliases:[])].map(v=>String(v||'').trim()).filter(Boolean);
  if(group.length>1)groups.push([...new Set(group)])
 }
 return groups
}
function accountAliasTokens(value,accountAliases){
 let raw=String(value||'').trim(),c=compact(raw),result=[raw];
 for(let group of dynamicAliasGroups(accountAliases)){
  let compacted=group.map(compact);
  if(compacted.some(x=>x&&c&&(x===c||x.includes(c)||c.includes(x))))result.push(...group)
 }
 return [...new Set(result.filter(Boolean))]
}
function accountEquivalent(a,b,accountAliases){
 let aa=accountAliasTokens(a,accountAliases).map(compact),bb=new Set(accountAliasTokens(b,accountAliases).map(compact));
 return aa.some(x=>x&&bb.has(x))
}
const BANK_ALIASES=[
 ['工商银行',['工商银行','中国工商银行','工行']],['建设银行',['建设银行','中国建设银行','建行']],['招商银行',['招商银行','招行']],['农业银行',['农业银行','中国农业银行','农行']],['中国银行',['中国银行','中行']],['交通银行',['交通银行','交行']],['邮储银行',['邮储银行','中国邮政储蓄银行','邮政储蓄']],['平安银行',['平安银行']],['浦发银行',['浦发银行','上海浦东发展银行']],['兴业银行',['兴业银行']],['民生银行',['民生银行']],['中信银行',['中信银行']],['光大银行',['光大银行','中国光大银行']],['广发银行',['广发银行','广东发展银行']],['华夏银行',['华夏银行']]
];
function normalizeAccountMethodValue(value){
 let v=String(value||'').trim().replace(/^[\s:：\-—–·|｜]+|[\s:：\-—–·|｜]+$/g,'');
 if(!v)return '';
 if(/已存入零钱通|存入零钱通|转入零钱通/.test(v))return '零钱通';
 if(/已存入(?:微信)?零钱|存入(?:微信)?零钱|转入(?:微信)?零钱/.test(v))return '零钱';
 if(/微信零钱通/.test(v))return '零钱通';
 if(/微信零钱/.test(v))return '零钱';
 return v
}
function paymentMethodText(lines){
 const methodRe=/^(?:支付方式|付款方式|收款方式|支付账户|付款账户|扣款账户|交易卡|付款卡|银行卡|退款方式|退款到账方式|退款到账账户|退款账户|退回方式|退款至|到账方式|入账方式|收款账户|转入账户)\s*[\s:：\-—–·|｜]*\s*(.*)$/i,
       statusRe=/^(?:当前状态|状态)\s*[\s:：\-—–·|｜]*\s*(.*)$/i,
       fieldLabel=/^(?:当前状态|状态|支付时间|交易时间|收款时间|退款时间|商品|商品说明|商户全称|商户名称|商家名称|收单机构|支付方式|付款方式|退款方式|退款到账方式|退款到账账户|退款账户|退回方式|退款至|到账方式|入账方式|收款账户|转入账户|交易单号|商户单号|订单号|账单服务|联系商家|商家电话)$/;
 for(let i=0;i<lines.length;i++){
  let line=String(lines[i]||'').trim(),m=line.match(methodRe);
  if(m){
   let direct=normalizeAccountMethodValue(m[1]);
   if(direct&&!fieldLabel.test(direct))return {value:direct,line:i,text:line,source:'method-field'};
   let next=normalizeAccountMethodValue(nextValue(lines,i));
   if(next&&!fieldLabel.test(next))return {value:next,line:i,text:line+' → '+next,source:'method-next-line'}
  }
  let sm=line.match(statusRe);
  if(sm){
   let direct=normalizeAccountMethodValue(sm[1]),next='';
   if(!direct||fieldLabel.test(direct))next=normalizeAccountMethodValue(nextValue(lines,i));
   let value=direct&&!fieldLabel.test(direct)?direct:next;
   if(/^(?:零钱|零钱通)$/.test(value))return {value,line:i,text:line+(next?' → '+next:''),source:'status-destination'}
  }
  // OCR sometimes drops the label completely but preserves the destination phrase.
  if(/已存入零钱通/.test(line))return {value:'零钱通',line:i,text:line,source:'status-phrase'};
  if(/已存入(?:微信)?零钱/.test(line))return {value:'零钱',line:i,text:line,source:'status-phrase'}
 }
 return {value:'',line:-1,text:'',source:''}
}
function accountHints(text,lines,platform){
 let method=paymentMethodText(lines);
 if(!method.value){
  if(/已存入零钱通|退款(?:方式|到账方式|账户|至)[\s:：\-—–·|｜]*零钱通|零钱通/.test(text))method={value:'零钱通',line:-1,text:'OCR全文：零钱通',source:'full-text'};
  else if(/已存入(?:微信)?零钱|退款(?:方式|到账方式|账户|至)[\s:：\-—–·|｜]*(?:微信)?零钱|(?:微信零钱|零钱)(?!通)/.test(text))method={value:'零钱',line:-1,text:'OCR全文：零钱',source:'full-text'};
  else if(/余额宝/.test(text))method={value:'余额宝',line:-1,text:'OCR全文：余额宝',source:'full-text'};
  else if(/花呗/.test(text))method={value:'花呗',line:-1,text:'OCR全文：花呗',source:'full-text'};
  else if(/数字人民币/.test(text))method={value:'数字人民币',line:-1,text:'OCR全文：数字人民币',source:'full-text'};
 }
 let pool=(method.value+' '+text),hints=[];
 if(method.value==='零钱通')hints.push({name:'零钱通',literal:'零钱通',tokens:['零钱通','微信零钱通'],confidence:.995,source:'explicit-settlement'});
 else if(method.value==='零钱')hints.push({name:'微信钱包',literal:'零钱',tokens:['零钱','微信零钱','微信钱包'],confidence:.995,source:'explicit-settlement'});
 else{
  if(/零钱通/.test(pool))hints.push({name:'零钱通',literal:method.value||'零钱通',tokens:['零钱通','微信零钱通'],confidence:.98,source:'explicit-method'});
  if(/(?:微信零钱|零钱)(?!通)/.test(pool))hints.push({name:'微信钱包',literal:method.value||'零钱',tokens:['微信钱包','微信零钱','零钱'],confidence:.95,source:'explicit-method'});
 }
 if(/余额宝/.test(pool))hints.push({name:'余额宝',literal:method.value||'余额宝',tokens:['余额宝'],confidence:.98,source:'explicit-method'});
 if(/花呗/.test(pool))hints.push({name:'花呗',literal:method.value||'花呗',tokens:['花呗'],confidence:.98,source:'explicit-method'});
 if(/数字人民币/.test(pool))hints.push({name:'数字人民币',literal:method.value||'数字人民币',tokens:['数字人民币'],confidence:.98,source:'explicit-method'});
 for(let [bank,aliases] of BANK_ALIASES)if(aliases.some(x=>pool.includes(x))){
  let card=/信用卡/.test(pool)?'信用卡':/储蓄卡|借记卡/.test(pool)?'储蓄卡':'';
  hints.push({name:bank+(card?card:''),literal:method.value||'',tokens:[bank,...aliases,card].filter(Boolean),confidence:.94,source:'explicit-bank'})
 }
 if(!hints.length&&platform==='微信')hints.push({name:'微信钱包',literal:'',tokens:['微信钱包','微信'],confidence:.74,source:'platform-default'});
 if(!hints.length&&platform==='支付宝')hints.push({name:'支付宝',literal:'',tokens:['支付宝'],confidence:.68,source:'platform-default'});
 if(!hints.length&&platform==='云闪付')hints.push({name:'云闪付',literal:'',tokens:['云闪付','银联'],confidence:.66,source:'platform-default'});
 return {hints,method}
}
function matchAccount(accounts,hints,accountAliases){
 let list=(Array.isArray(accounts)?accounts:[]).map(x=>typeof x==='string'?x:x?.name).filter(Boolean),ranked=[];
 for(let account of list){
  let bestForAccount=null,accountCompact=compact(account),accountTokens=accountAliasTokens(account,accountAliases).map(compact).filter(Boolean);
  for(let h of hints){
   let score=0,matchKind='',literal=compact(h.literal||''),canonical=compact(h.name||'');
   if(literal&&accountCompact===literal){score=180;matchKind='exact-payment-method'}
   else if(literal&&accountEquivalent(account,h.literal,accountAliases)){score=150;matchKind='payment-method-alias'}
   else if(canonical&&accountCompact===canonical){score=138;matchKind='exact-rule-name'}
   for(let token of h.tokens||[]){
    let hintTokens=accountAliasTokens(token,accountAliases).map(compact).filter(Boolean);
    for(let ca of accountTokens)for(let ct of hintTokens){
     if(ca===ct&&score<126){score=126;matchKind='alias-exact'}
     else if((ca.includes(ct)||ct.includes(ca))&&score<86){score=86;matchKind='contains'}
    }
   }
   if(/信用卡/.test(h.name)&&/信用卡/.test(account))score+=12;
   if(/储蓄卡/.test(h.name)&&/储蓄卡|借记卡/.test(account))score+=12;
   if(h.source==='platform-default')score-=18;
   let item={account,hint:h,score,matchKind,matchedAlias:/alias/.test(matchKind)};
   if(!bestForAccount||item.score>bestForAccount.score)bestForAccount=item
  }
  if(bestForAccount)ranked.push(bestForAccount)
 }
 ranked.sort((a,b)=>b.score-a.score||a.account.localeCompare(b.account,'zh-CN'));
 let best=ranked[0];
 return best&&best.score>=76?{...best,candidates:ranked.slice(0,8).map(x=>({account:x.account,score:x.score,matchKind:x.matchKind,source:x.hint.source,literal:x.hint.literal||'',rule:x.hint.name||''}))}:null
}
function detectAccount(text,lines,platform,context,evidence){
 let {hints,method}=accountHints(text,lines,platform),matched=matchAccount(context?.accounts,hints,context?.accountAliases),bestHint=hints[0];
 if(matched){
  let confidence=clamp01(matched.hint.confidence*(matched.score>=150?1:matched.score>=120?.96:.9));
  evidence.push('账户匹配：'+matched.account+(method.value?' ← '+method.value:'')+'（'+matched.matchKind+'）');
  return {...field(matched.account,confidence,matched.hint.source,[method.text].filter(Boolean)),matched:true,suggested:matched.hint.name,paymentMethod:method.value,methodSource:method.source||'',aliasMatched:!!matched.matchedAlias,matchKind:matched.matchKind,candidates:matched.candidates}
 }
 if(bestHint){evidence.push('账户建议：'+bestHint.name+(method.value?' ← '+method.value:''));return {...field(bestHint.name,bestHint.confidence*.76,bestHint.source,[method.text].filter(Boolean)),matched:false,suggested:bestHint.name,paymentMethod:method.value,methodSource:method.source||'',candidates:[]}}
 return {...field('',0,'account-rules'),matched:false,suggested:'',paymentMethod:method.value,methodSource:method.source||'',candidates:[]}
}

function transferAccountMatch(raw,context){
 let value=normalizeAccountMethodValue(raw),accounts=Array.isArray(context?.accounts)?context.accounts:[];
 if(!value)return null;
 let names=accounts.map(x=>typeof x==='string'?x:x?.name).filter(Boolean);
 let exact=names.find(a=>compact(a)===compact(value));
 if(exact)return {value:exact,matched:true,raw:value,matchKind:'exact-transfer-account'};

 // Bank/card descriptions from payment apps are more verbose than ledger names,
 // e.g. "工商银行银联储蓄卡[1196]" vs "工商银行储蓄卡".
 // Build a bank+card hint from this field only; do not use the rest of the screenshot.
 let bankDef=BANK_ALIASES.find(([bank,aliases])=>aliases.some(x=>value.includes(x))),card=/信用卡/.test(value)?'信用卡':/储蓄卡|借记卡/.test(value)?'储蓄卡':'';
 if(bankDef){
   let [bank,aliases]=bankDef,candidates=names.map(name=>{
     let nc=compact(name),score=0;
     if(aliases.some(x=>nc.includes(compact(x))))score+=120;
     if(card==='信用卡'){
       if(/信用卡/.test(name))score+=35;
       else if(/储蓄卡|借记卡/.test(name))score-=80;
     }else if(card==='储蓄卡'){
       if(/储蓄卡|借记卡/.test(name))score+=35;
       else if(/信用卡/.test(name))score-=80;
     }
     let tail=value.match(/[\[［](\d{3,6})[\]］]/)?.[1]||'';
     if(tail&&name.includes(tail))score+=80;
     return {name,score}
   }).sort((a,b)=>b.score-a.score);
   if(candidates[0]?.score>=120&&(candidates.length<2||candidates[0].score>candidates[1].score))
     return {value:candidates[0].name,matched:true,raw:value,matchKind:'bank-card-field'};
 }
 let hint={name:value,literal:value,tokens:accountAliasTokens(value,context?.accountAliases),confidence:.995,source:'explicit-transfer'};
 let matched=matchAccount(accounts,[hint],context?.accountAliases);
 return matched?{value:matched.account,matched:true,raw:value,matchKind:matched.matchKind}:{value:'',matched:false,raw:value,matchKind:''}
}
function detectTransfer(text,lines,context,evidence){
 // WeChat commonly renders: “转入零钱通-来自零钱”. Treat the direction words as authoritative,
 // even when the same page also says “支付成功”. This is a ledger transfer, not consumption.
 let patterns=[
  /转入\s*([^\n\r\-—–]+?)\s*[\-—–]+\s*来自\s*([^\n\r]+)/i,
  /转入\s*([^\n\r]+?)\s+来自\s*([^\n\r]+)/i
 ];
 let m=null;for(let re of patterns){m=text.match(re);if(m)break}
 if(!m)return null;
 let destination=transferAccountMatch(m[1],context),source=transferAccountMatch(m[2],context);
 if(!destination?.matched&&!source?.matched)return null;
 let ev='明确转账：'+String(m[2]).trim()+' → '+String(m[1]).trim();evidence.push(ev);
 return {
  type:field('转账',.995,'explicit-transfer-phrase',[m[0]]),
  account:source?.matched?{...field(source.value,.995,'explicit-transfer-source',[m[0]]),matched:true,suggested:source.raw,matchKind:source.matchKind,candidates:[]}:null,
  account2:destination?.matched?{...field(destination.value,.995,'explicit-transfer-destination',[m[0]]),matched:true,suggested:destination.raw,matchKind:destination.matchKind,candidates:[]}:null,
  rawSource:String(m[2]).trim(),rawDestination:String(m[1]).trim()
 }
}

function detectUnionPayTransfer(text,lines,context,evidence){
 if(!/云闪付交易详情|云闪付/.test(text))return null;
 let title=lines.find(x=>/还款\s*[：:]/.test(x))||'';
 let tm=title.match(/还款\s*[：:]\s*(.+)$/);
 if(!tm)return null;
 let destinationRaw=String(tm[1]||'').trim(),sourceRaw='';
 const readField=(labelRe)=>{
   for(let i=0;i<lines.length;i++){
     let m=lines[i].match(labelRe);if(!m)continue;
     let direct=String(m[1]||'').trim();
     if(direct)return direct;
     let next=String(lines[i+1]||'').trim();
     if(next)return next;
   }
   return '';
 };
 sourceRaw=readField(/^付款方式\s*[：:]?\s*(.*)$/);
 let preciseDest=readField(/^信用卡号\s*[：:]?\s*(.*)$/);if(preciseDest)destinationRaw=preciseDest;

 // Match each leg independently. Never allow the whole screenshot to influence either side.
 let source=transferAccountMatch(sourceRaw,context),destination=transferAccountMatch(destinationRaw,context);
 evidence.push('云闪付信用卡还款：'+sourceRaw+' → '+destinationRaw);
 return {
   type:field('转账',.995,'unionpay-credit-repayment',[title]),
   account:source?.matched?{...field(source.value,.995,'unionpay-repayment-source',[sourceRaw]),matched:true,suggested:source.raw,matchKind:source.matchKind,candidates:[]}:null,
   account2:destination?.matched?{...field(destination.value,.995,'unionpay-repayment-destination',[destinationRaw]),matched:true,suggested:destination.raw,matchKind:destination.matchKind,candidates:[]}:null,
   rawSource:sourceRaw,rawDestination:destinationRaw
 }
}

function historyRows(context){
 let rows=Array.isArray(context?.history)?context.history:Array.isArray(context?.rows)?context.rows:[];
 return rows.filter(row=>{if(!row||row.deleted_at||row.is_deleted)return false;try{return JSON.parse(row?.extras||'{}')._starDeleted!==true}catch{return true}})
}
function amountHistoryMatch(amount,type,account,context,evidence){
 if(!['支出','收入'].includes(type)||!Number.isFinite(Number(amount))||Number(amount)<=0)return null;
 let cents=Math.round(Number(amount)*100);
 if(Math.abs(Number(amount)*100-cents)>1e-6)return null;
 let matches=historyRows(context).filter(row=>{
  if(!row||row.type!==type||!['','人民币','CNY'].includes(String(row.currency||'')))return false;
  let n=Number(row.amount);return Number.isFinite(n)&&n>0&&Math.abs(n*100-cents)<=1e-6
 });
 if(!matches.length)return null;
 // Any incomplete or conflicting match makes amount alone too weak to choose a preset.
 let choices=matches.map(row=>[String(row.account||'').trim(),String(row.category||'').trim(),String(row.subcategory||'').trim()]);
 if(choices.some(parts=>parts.some(part=>!part)))return null;
 let key=choices[0].join('\u0000');if(choices.some(parts=>parts.join('\u0000')!==key))return null;
 let [matchedAccount,category,subcategory]=choices[0],accounts=(context?.accounts||[]).map(x=>typeof x==='string'?x:x?.name);
 if(!accounts.includes(matchedAccount))return null;
 if(account.value&&account.source!=='platform-default'&&!accountEquivalent(account.value,matchedAccount,context?.accountAliases))return null;
 evidence.push('同金额历史预填：'+matchedAccount+' / '+category+' / '+subcategory+'（'+matches.length+' 笔一致）');
 return {account:matchedAccount,category,subcategory,count:matches.length}
}
function validHistoryTerm(v){
 let s=compact(v);return s.length>=2&&!/^\d+$/.test(s)&&!/^20\d{2}(?:\d{2}){0,5}$/.test(s)&&!/^(?:微信|支付宝|云闪付|支付|付款|账单|订单|商家|商品|人民币|日常账本|消费时间|交易时间|支付时间)$/.test(s)?s:''
}
function historyVariants(value,kind='generic'){
 let raw=String(value||'').trim(),out=[];
 let push=v=>{v=validHistoryTerm(v);if(v&&v.length<=42&&!out.includes(v))out.push(v)};
 push(raw);
 for(let part of raw.split(/[\s,，;；|｜/\\:：()（）【】\[\]<>《》\-—_]+/))push(part);
 if(kind==='merchant'||kind==='note'){
  let stripped=merchantCompact(raw)
   .replace(/(?:会员商店|会员店|旗舰店|专营店|便利店|门店|商店|商品订单|商品|订单|消费|付款|收款|支付)$/g,'');
  push(stripped);
 }
 return out
}
function longestCommonRun(a,b){
 a=String(a||'');b=String(b||'');if(!a||!b)return 0;
 let prev=new Array(b.length+1).fill(0),best=0;
 for(let i=1;i<=a.length;i++){
  let cur=new Array(b.length+1).fill(0);
  for(let j=1;j<=b.length;j++)if(a[i-1]===b[j-1]){cur[j]=prev[j-1]+1;if(cur[j]>best)best=cur[j]}
  prev=cur
 }
 return best
}
function historyTermHit(term,ocr){
 if(!term)return {hit:false,score:0,kind:''};
 if(ocr.includes(term))return {hit:true,score:1,kind:'exact'};
 if(term.length>=4){
  let run=longestCommonRun(term,ocr),ratio=run/term.length;
  if(run>=4&&ratio>=.62)return {hit:true,score:.68,kind:'fuzzy-'+run}
 }
 return {hit:false,score:0,kind:''}
}
function categoryHistoryMatch(text,merchant,account,type,context,evidence){
 if(!['支出','收入'].includes(type))return null;
 let rows=historyRows(context);if(!rows.length)return null;
 let ocr=compact(text),merchantTerm=validHistoryTerm(merchant),accountTerm=validHistoryTerm(account),
     groups=new Map(),matched=0,totalScore=0,rowDebug=[];
 for(let row of rows){
  if(!row||String(row.type||'')!==type)continue;
  let category=String(row.category||'').trim(),subcategory=String(row.subcategory||'').trim();if(!category||!subcategory)continue;
  let score=0,reasons=[],semanticHits=0,independent=new Set();

  const fields=[
   ['merchant',row.merchant,9],
   ['note',row.note,5],
   ['account',row.account,3.5],
   ['tags',row.tags,2.5]
  ];
  for(let [kind,value,weight] of fields){
   let best=0,bestTerm='',bestKind='';
   for(let term of historyVariants(value,kind)){
    let hit=historyTermHit(term,ocr);
    if(hit.hit&&hit.score>best){best=hit.score;bestTerm=term;bestKind=hit.kind}
   }
   if(best){
    let gained=weight*best;score+=gained;independent.add(kind);
    if(kind==='merchant'||kind==='note'||kind==='tags')semanticHits++;
    reasons.push(kind+':'+bestTerm+'('+bestKind+')')
   }
  }

  // Parsed fields are secondary boosts, not the primary lookup direction.
  // Main direction: small historical fingerprints -> large OCR page.
  let rm=compact(row.merchant||''),rn=compact(row.note||'');
  if(merchantTerm&&((rm&&(rm===merchantTerm||rm.includes(merchantTerm)||merchantTerm.includes(rm)))||(rn&&rn.includes(merchantTerm)))){
   score+=5;semanticHits++;independent.add('parsedMerchant');reasons.push('parsedMerchant')
  }
  if(accountTerm&&accountEquivalent(row.account||'',account,context?.accountAliases)){
   score+=2.5;independent.add('parsedAccount');reasons.push('parsedAccount')
  }

  // Account-only matches are too common to infer a category.
  if(!semanticHits&&independent.size<2)continue;
  if(score<4.5)continue;

  matched++;totalScore+=score;
  let key=category+'\u0000'+subcategory,
      g=groups.get(key)||{category,subcategory,score:0,count:0,semanticHits:0,latest:'',rows:[]};
  g.score+=score;g.count++;g.semanticHits+=semanticHits;
  let d=String(row.date||'');if(d>g.latest)g.latest=d;
  if(g.rows.length<8)g.rows.push({date:d,merchant:row.merchant||'',note:row.note||'',account:row.account||'',score:round2(score),reasons});
  groups.set(key,g);
  if(rowDebug.length<40)rowDebug.push({category,subcategory,score:round2(score),reasons,date:d})
 }
 if(!groups.size)return null;
 let ranked=[...groups.values()].sort((a,b)=>b.score-a.score||b.count-a.count||String(b.latest).localeCompare(String(a.latest))),
     top=ranked[0],second=ranked[1],share=top.score/Math.max(totalScore,1),margin=top.score-(second?.score||0);
 let confidence=clamp01(.44+share*.32+Math.min(top.count,8)*.025+Math.min(margin,22)*.007+Math.min(top.semanticHits,6)*.012);
 if(top.count===1&&top.score<7)confidence=Math.min(confidence,.57);
 if(confidence<.58)return null;
 evidence.push('历史指纹分类：'+top.category+' / '+top.subcategory+'（匹配 '+matched+' 笔；该组合 '+top.count+' 笔）');
 return {
  category:field(top.category,confidence,'history-fingerprint',['历史字段→OCR全文']),
  subcategory:field(top.subcategory,confidence,'history-fingerprint',['历史字段→OCR全文']),
  debug:{
   direction:'history-small-to-ocr-large',
   matchedRows:matched,totalScore:round2(totalScore),topShare:round2(share),
   candidates:ranked.slice(0,8).map(x=>({category:x.category,subcategory:x.subcategory,score:round2(x.score),count:x.count,semanticHits:x.semanticHits,latest:x.latest,rows:x.rows})),
   matchedRowsDebug:rowDebug.slice(0,24)
  }
 }
}
function parseLedgerTime(v){
 let s=String(v||'').trim();if(!s)return NaN;
 let t=Date.parse(s.replace(' ','T'));return Number.isFinite(t)?t:NaN
}
function duplicateHistoryMatch(dateField,amount,merchant,account,type,context,evidence,warnings){
 if(!dateField||dateField.source!=='ocr-date'||!dateField.value)return null;
 let target=parseLedgerTime(dateField.value);if(!Number.isFinite(target))return null;
 let rows=historyRows(context),merchantTerm=validHistoryTerm(merchant),accountTerm=compact(account||''),amountNum=Number(amount),best=null;
 for(let row of rows){
  let t=parseLedgerTime(row?.date);if(!Number.isFinite(t))continue;
  let delta=Math.abs(target-t)/1000;if(delta>300)continue;
  let score=delta<=3?8:delta<=30?6.5:delta<=90?5:delta<=180?3.5:2,
      reasons=['时间差 '+Math.round(delta)+' 秒'],strong=delta<=3;
  let rowAmount=Number(row.amount);
  if(Number.isFinite(amountNum)&&Number.isFinite(rowAmount)){
   if(moneyClose(amountNum,rowAmount)){score+=5;strong=true;reasons.push('金额相同')}
   else score-=3
  }
  if(type&&String(row.type||'')===String(type)){score+=1;reasons.push('类型相同')}
  let rm=compact(row.merchant||''),rn=compact(row.note||'');
  if(merchantTerm&&((rm&&(rm.includes(merchantTerm)||merchantTerm.includes(rm)))||(rn&&rn.includes(merchantTerm)))){
   score+=3.5;strong=true;reasons.push('商家/备注相似')
  }
  if(accountTerm&&accountEquivalent(row.account||'',account,context?.accountAliases)){score+=2;reasons.push('账户相同/别名等价')}
  if(!strong||score<8)continue;
  if(!best||score>best.score||score===best.score&&delta<best.delta)best={row,score,delta,reasons}
 }
 if(!best)return null;
 let confidence=clamp01(.55+Math.min(best.score,16)*.028),
     r=best.row,msg='可能重复账单：'+String(r.date||'')+(r.amount?' · ¥'+Number(r.amount):'');
 warnings.push(msg);evidence.push('重复检测：'+msg+' ← '+best.reasons.join('、'));
 return {
  detected:true,confidence,message:msg,
  matched:{id:String(r.id||''),date:String(r.date||''),type:String(r.type||''),amount:String(r.amount||''),account:String(r.account||''),merchant:String(r.merchant||''),note:String(r.note||''),category:String(r.category||''),subcategory:String(r.subcategory||'')},
  reasons:best.reasons,deltaSeconds:round2(best.delta)
 }
}



// rc13 document grouper -----------------------------------------------------
// One screenshot may contain one transaction detail or many repeated rows.
// The grouper only decides row boundaries/context; each row is still parsed by
// the same single-transaction recognizer below.
function parseMonthHeader(line){
 let m=String(line||'').match(/^\s*(20\d{2})\s*年\s*(\d{1,2})\s*月(?:\s*[v∨⌄˅>]?)?\s*$/i);
 return m?{year:+m[1],month:+m[2]}:null
}
function parseListDateAnchor(line,yearHint,monthHint){
 let s=String(line||'').trim(),m=s.match(/(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?/);
 // iOS Vision commonly reads 月/日 in compact bill-list dates as A/F/E.
 // Only accept this fallback when a time is present and the caller supplies
 // month/list context; this keeps the tolerance local to document grouping.
 if(!m&&monthHint){
  let x=s.match(/(?:^|\s)(\d{1,2})\s*[A-Z]\s*(\d{1,2})\s*[A-Z]\s*(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?(?:\s|$)/i);
  if(x)m=[x[0],'',x[1],x[2],x[3],x[4],x[5]||'0'];
 }
 if(!m)return null;
 let y=+(m[1]||yearHint||0),mo=+m[2],d=+m[3],hh=+m[4],mm=+m[5],ss=+(m[6]||0);
 if(!y||mo<1||mo>12||d<1||d>31||hh>23||mm>59||ss>59)return null;
 return {value:`${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')} ${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}:${String(ss).padStart(2,'0')}`,year:y,month:mo,day:d,hour:hh,minute:mm,text:s}
}
function signedListAmount(line){
 let s=String(line||'').trim();if(!s||/余额|剩余|积分|额度/.test(s))return null;
 let m=s.match(/([+\-−])\s*(?:[¥￥]\s*)?(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)/);
 if(!m)return null;
 let n=Number(m[2].replace(/,/g,''));if(!Number.isFinite(n)||n>1e8)return null;
 let signed=(m[1]==='-'||m[1]==='−')?-n:n;
 return {signed:round2(signed),value:round2(Math.abs(n)),raw:m[0],text:s}
}
function listMerchantCandidate(line){
 let s=String(line||'').trim();if(!s)return '';
 if(parseMonthHeader(s)||signedListAmount(s)){
  s=s.replace(/[+\-−]\s*(?:[¥￥]\s*)?\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?/g,' ').replace(/\s+/g,' ').trim()
 }
 if(!s||/^\d+$/.test(s)||/^[-+¥￥\d.,\s]+$/.test(s))return '';
 if(/^(?:零钱明细|零钱通明细|账单明细|账单|明细|全部交易|全部账单|收入|支出|筛选|关闭|返回)$/.test(s))return '';
 if(/零钱余额|账户余额|余额\s*[:：]?\s*[\d.,]+|^20\d{2}\s*年\s*\d{1,2}\s*月/.test(s))return '';
 return cleanMerchant(s)
}
function pageContextFromText(text){
 let t=String(text||'');
 if(/零钱通明细/.test(t))return {platform:'微信',pageType:'微信零钱通明细',accountHint:'零钱通'};
 if(/零钱明细/.test(t))return {platform:'微信',pageType:'微信零钱明细',accountHint:'零钱'};
 if(/微信/.test(t)&&/(?:账单明细|账单列表|全部账单)/.test(t))return {platform:'微信',pageType:'微信账单列表',accountHint:''};
 if(/支付宝/.test(t)&&/(?:账单|明细)/.test(t))return {platform:'支付宝',pageType:'支付宝账单列表',accountHint:''};
 // Generic bill-list screenshots (including app bill pages without a visible
 // platform name) are still eligible when month headers + repeated rows exist.
 if(/全部账单|查找交易|收支统计/.test(t))return {platform:'',pageType:'账单列表',accountHint:''};
 return {platform:'',pageType:'重复账单列表',accountHint:''}
}
function parseAlipayListDate(line,yearHint,monthHint){
 let s=String(line||'').trim(),m=s.match(/(\d{1,2})\s*[-－]\s*(\d{2})(?:\s+)?(\d{2})\s*:\s*(\d{1,2})/);
 if(!m)return null;
 let mo=+m[1],d=+m[2],hh=+m[3],rawMin=String(m[4]||''),mm=rawMin.length>=2?+rawMin.slice(0,2):+(rawMin+'0'),y=+yearHint;
 if(!y||mo<1||mo>12||d<1||d>31||hh>23||mm>59)return null;
 return {value:`${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')} ${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}:00`,year:y,month:mo,day:d,hour:hh,minute:mm,text:s}
}
function alipaySignedSuffix(line){
 let raw=String(line||'').trim(),m=raw.match(/([+\-−])\s*(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)\s*$/);
 if(!m)return null;let n=Number(m[2].replace(/,/g,''));if(!Number.isFinite(n)||n<=0)return null;
 return {value:round2(n),sign:(m[1]==='-'||m[1]==='−')?-1:1,raw:m[0],text:raw,attached:raw.slice(0,m.index).trim().length>0}
}
function alipayStandaloneAmount(line){
 let raw=String(line||'').trim(),signed=alipaySignedSuffix(raw);if(signed&&!signed.attached)return signed;
 let x=raw.replace(/[¥￥\s]/g,''),m=x.match(/^(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)(?:[^\d].*)?$/);
 if(!m)return null;let n=Number(m[1].replace(/,/g,''));if(!Number.isFinite(n)||n<=0||n>1e8)return null;
 return {value:round2(n),sign:0,raw,text:raw,attached:false}
}
function stripAlipayAttachedAmount(line){
 return String(line||'').replace(/\s*[+\-−]\s*\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?\s*$/,'').trim()
}
function groupAlipayDocument(source,context={}){
 let text=cleanText(source),lines=linesOf(text);
 if(!(/搜索交易记录/.test(text)&&/收支分析/.test(text)&&/(?:全部|支出|收入|转账|退款)/.test(text)))return null;
 let nowRaw=String(context?.now||''),now=new Date(nowRaw.replace(' ','T'));if(!Number.isFinite(now.getTime()))now=new Date();
 let year=now.getFullYear(),mh=text.match(/(\d{1,2})\s*月/),monthHint=mh?+mh[1]:now.getMonth()+1,anchors=[];
 for(let i=0;i<lines.length;i++){let a=parseAlipayListDate(lines[i],year,monthHint);if(a)anchors.push({...a,line:i})}
 // Once the page signature is certain, never fall back to generic single OCR.
 if(!anchors.length)return {detected:true,platform:'支付宝',pageType:'支付宝账单列表',accountHint:'支付宝',lineCount:lines.length,anchorCount:0,signedAmountCount:0,merchantCandidateCount:0,groups:[],excludedClosed:0};

 const noise=/搜索交易记录|^全部$|^支出$|^收入$|^转账$|^退款$|^搜索$|筛选|收支分析|支出[¥￥]|收入[¥￥]|^\d+月|^[!！•·.]+$/;
 let rows=[];
 for(let ai=0;ai<anchors.length;ai++){
  let a=anchors[ai],prev=ai?anchors[ai-1].line:-1,start=Math.max(prev+1,a.line-8),tokens=[];
  for(let i=start;i<a.line;i++){
   let x=String(lines[i]||'').trim();if(!x||noise.test(x))continue;
   tokens.push({text:x,line:i,standalone:alipayStandaloneAmount(x),suffix:alipaySignedSuffix(x)})
  }
  let closed=tokens.some(t=>/交易关闭/.test(t.text)),refund=tokens.some(t=>/有退款|退款成功/.test(t.text)),
      incomeLabel=tokens.some(t=>/^收入$/.test(t.text)),
      attached=tokens.find(t=>t.suffix?.attached),
      amountTok=attached||tokens.find(t=>t.standalone),
      amount=attached?.suffix||amountTok?.standalone||null,
      ordinary=tokens.filter(t=>!t.standalone&&!t.suffix?.attached&&!/交易关闭|有退款|退款成功|自动扣款成功|^收入$/.test(t.text)),
      merchant=cleanMerchant(stripAlipayAttachedAmount(attached?.text||ordinary[0]?.text||'')),
      category=attached?(ordinary[0]?.text||''):(ordinary[1]?.text||'');
  rows.push({anchor:a,merchant,category,merchantLine:attached?.line??ordinary[0]?.line??-1,amount,amountLine:amountTok?.line??-1,closed,refund,incomeLabel})
 }
 let groups=[],seen=new Set(),excludedClosed=0;
 for(let r of rows){
  if(r.closed){excludedClosed++;continue} if(!r.amount)continue;
  let isYield=/余额宝[-—]?收益发放|收益发放/.test(r.merchant),isAutoIn=/余额宝[-—]?自动转入|自动转入/.test(r.merchant),
      type=(r.amount.sign>0||r.incomeLabel||r.refund||isYield||isAutoIn)?'收入':'支出',
      signed=type==='收入'?r.amount.value:-r.amount.value,key=[r.anchor.value,signed,compact(r.merchant)].join('|');
  if(seen.has(key))continue;seen.add(key);
  groups.push({index:groups.length,line:r.anchor.line,date:r.anchor.value,merchant:r.merchant,signedAmount:signed,amount:r.amount.value,type,categoryHint:r.category,rawLines:[r.merchant,r.category,r.anchor.text,r.amount.text].filter(Boolean),source:{dateLine:r.anchor.line,amountLine:r.amountLine,merchantLine:r.merchantLine}})
 }
 return {detected:true,platform:'支付宝',pageType:'支付宝账单列表',accountHint:'支付宝',lineCount:lines.length,anchorCount:anchors.length,signedAmountCount:rows.filter(r=>r.amount).length,merchantCandidateCount:rows.length,groups,excludedClosed}
}
function alipayParserSelfTest(){
 const sample=`全部
21:58
• 搜索交易记录
支出
收入
转账
搜索
退款
筛选、
8月7
支出¥2,629.84
收入￥330.00
收支分析＞
米家电煮锅1.5L 分体式 带蒸笼
+30.00
收入
有退款
08-18 20:20
松下HV23直板夹直发卷发棒两用.-125.00
日用百货
08-18 17:26
米家空气净化器25，2021年8月…
+120.00
收入
08-18 13:50
小米商城
329.00
数码电器
交易关闭
08-17 09:38
余额宝-自动转入
208.74
投资理财
08-16 00:49
分账-基础软件服务费（512719139118..-1.26
商业服务
08-15 19:18`;
 return groupAlipayDocument(sample,{now:'2026-10-04 21:58:00'})
}
function groupDocument(source,context={}){
 let ali=groupAlipayDocument(source,context);if(ali)return ali;

 let text=cleanText(source),lines=linesOf(text),nowRaw=String(context?.now||''),now=new Date(nowRaw.replace(' ','T'));if(!Number.isFinite(now.getTime()))now=new Date();
 let monthByLine=new Array(lines.length),active={year:now.getFullYear(),month:now.getMonth()+1};
 for(let i=0;i<lines.length;i++){let h=parseMonthHeader(lines[i]);if(h)active=h;monthByLine[i]={...active}}

 let anchors=[],amounts=[],merchants=[];
 for(let i=0;i<lines.length;i++){
  let hint=monthByLine[i]||active,a=parseListDateAnchor(lines[i],hint.year,hint.month);
  if(a){
   // Explicit month headers own the year. This also fixes cross-month lists.
   a.year=hint.year;
   a.value=`${hint.year}-${String(a.month).padStart(2,'0')}-${String(a.day).padStart(2,'0')} ${String(a.hour).padStart(2,'0')}:${String(a.minute).padStart(2,'0')}:00`;
   anchors.push({...a,line:i})
  }
  let am=signedListAmount(lines[i]);if(am)amounts.push({...am,line:i});
 }

 // Build merchant candidates only from row-like text near the transaction
 // region. Header controls and month summaries are deliberately excluded.
 const headerNoise=/账单|全部账单|查找交易|收支统计|支出[¥￥]|收入[¥￥]|^\d{1,2}:\d{2}|^[•·.]+$/;
 for(let i=0;i<lines.length;i++){
  let hint=monthByLine[i]||active;
  if(parseListDateAnchor(lines[i],hint.year,hint.month)||signedListAmount(lines[i])||parseMonthHeader(lines[i])||headerNoise.test(lines[i]))continue;
  let m=listMerchantCandidate(lines[i]);if(m)merchants.push({value:m,line:i,text:lines[i]})
 }

 // OCR reading order on iOS is not row-stable. A visual pair of rows may be
 // emitted as merchant1,date1,merchant2,date2,amount1,amount2. Reconstruct
 // amounts in local chronological batches instead of requiring line proximity.
 let amountForAnchor=new Map(),usedAmounts=new Set();
 let boundaries=[...anchors.map(a=>a.line),lines.length];
 for(let ai=0;ai<anchors.length;){
  // A batch is a consecutive run of anchors before the first still-unused
  // signed amount following the run. Amounts then preserve visual row order.
  let batchStart=ai,batchEnd=ai;
  while(batchEnd+1<anchors.length){
   let between=amounts.some((am,idx)=>!usedAmounts.has(idx)&&am.line>anchors[batchEnd].line&&am.line<anchors[batchEnd+1].line);
   if(between)break;
   // Do not merge across a month header.
   let crossed=false;
   for(let k=anchors[batchEnd].line+1;k<anchors[batchEnd+1].line;k++)if(parseMonthHeader(lines[k])){crossed=true;break}
   if(crossed)break;
   batchEnd++;
  }
  let batchCount=batchEnd-batchStart+1,
      lo=anchors[batchStart].line-2,
      hi=batchEnd+1<anchors.length?anchors[batchEnd+1].line:lines.length,
      candIdx=[];
  for(let k=0;k<amounts.length;k++)if(!usedAmounts.has(k)&&amounts[k].line>=lo&&amounts[k].line<hi)candIdx.push(k);
  // Prefer the first N signed amounts after/around this anchor batch. Summary
  // totals are unsigned and therefore never enter this set.
  candIdx.sort((x,y)=>amounts[x].line-amounts[y].line);
  for(let j=0;j<batchCount&&j<candIdx.length;j++){
   let idx=candIdx[j];amountForAnchor.set(batchStart+j,amounts[idx]);usedAmounts.add(idx)
  }
  ai=batchEnd+1;
 }

 // Merchant reconstruction: for each date, prefer the nearest unused text
 // before it. This naturally maps merchant1/date1, merchant2/date2 layouts.
 let merchantForAnchor=new Map(),usedMerchants=new Set();
 for(let ai=0;ai<anchors.length;ai++){
  let a=anchors[ai],best=-1,bestScore=1e9;
  for(let mi=0;mi<merchants.length;mi++){
   if(usedMerchants.has(mi))continue;
   let m=merchants[mi],d=Math.abs(m.line-a.line),after=m.line>a.line?2.5:0;
   if(d>5)continue;
   let score=d+after;
   if(score<bestScore){best=mi;bestScore=score}
  }
  if(best>=0){merchantForAnchor.set(ai,merchants[best]);usedMerchants.add(best)}
 }

 let ctx=pageContextFromText(text),groups=[],seen=new Set();
 for(let ai=0;ai<anchors.length;ai++){
  let a=anchors[ai],am=amountForAnchor.get(ai),mc=merchantForAnchor.get(ai);
  if(!am)continue;
  let merchant=mc?.value||'',key=[a.value,am.signed,compact(merchant)].join('|');if(seen.has(key))continue;seen.add(key);
  groups.push({index:groups.length,line:a.line,date:a.value,merchant,signedAmount:am.signed,amount:am.value,type:am.signed>=0?'收入':'支出',rawLines:[mc?.text||'',a.text,am.text].filter(Boolean),source:{dateLine:a.line,amountLine:am.line,merchantLine:mc?.line??-1}})
 }
 let strong=groups.filter(g=>g.amount>0&&g.date).length,merchantCount=groups.filter(g=>g.merchant).length,explicitList=ctx.pageType!=='重复账单列表',detected=strong>=2&&(explicitList||merchantCount>=Math.min(2,strong));
 return {detected,platform:ctx.platform,pageType:ctx.pageType,accountHint:ctx.accountHint,lineCount:lines.length,anchorCount:anchors.length,signedAmountCount:amounts.length,merchantCandidateCount:merchants.length,groups}
}
function groupSyntheticText(group,doc){
 let out=[];if(doc.platform)out.push(doc.platform);if(doc.pageType)out.push(doc.pageType);
 if(group.merchant)out.push('商家名称: '+group.merchant);
 out.push(group.date.replace(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):\d{2}$/,'$1年$2月$3日 $4:$5'));
 out.push((group.signedAmount>=0?'+':'-')+Number(group.amount).toFixed(2));
 if(doc.accountHint)out.push('支付方式: '+doc.accountHint);
 return out.join('\n')
}

function rc12MultiRecords(base,text,lines,amountInfo,transfer){
 let records=[{type:base.type,amount:base.amount,date:base.date,merchant:base.merchant,note:base.note,account:base.account,account2:base.account2,category:base.category,subcategory:base.subcategory,relationRole:transfer?'transfer':'auto'}],used=new Set();
 let main=Number(base.amount?.value),push=(kind,cand,type,role,needs=false)=>{if(!cand||!Number.isFinite(Number(cand.value))||Number(cand.value)<=0)return;let key=kind+'|'+cand.line+'|'+cand.value;if(used.has(key))return;if(Number.isFinite(main)&&moneyClose(Number(cand.value),main)&&kind!=='refund')return;used.add(key);records.push({type:field(type,.9,'rc12-explicit-cash-event',[cand.text||'']),amount:field(round2(cand.value),clamp01(.62+Math.max(0,cand.score||0)/220),'rc12-explicit-cash-event',[cand.text||'']),date:base.date,merchant:base.merchant,note:field('',1,'no-auto-note'),account:base.account,account2:field('',0,'account2-rules'),category:field('',0,'rc12-extra-event'),subcategory:field('',0,'rc12-extra-event'),relationRole:role,needsConfirmation:needs})};
 let cands=amountInfo.amounts?.candidates||[],findRole=role=>cands.filter(x=>x.role===role).sort((a,b)=>(b.score||0)-(a.score||0))[0];
 // Fee/refund are extra real flows only when the screenshot explicitly labels them and they are distinct from the main flow.
 let fee=findRole('fee'),feeSeparate=!!transfer||/(?:另付|另收|额外|另扣|扣收|收取)\s*(?:的)?\s*(?:手续费|服务费)|(?:手续费|服务费)\s*(?:另付|另收|额外扣除|单独扣除)/.test(text);if(feeSeparate)push('fee',fee,'支出','fee',true);
 if(base.type?.value!=='收入'||!amountInfo.amounts?.refund||!moneyClose(Number(amountInfo.amounts.refund),main))push('refund',findRole('refund'),'收入','refund',true);
 // Explicit cashback/rebate arrival. Do not treat ordinary discounts/coupons as income.
 let rebate=cands.filter(x=>/(?:返现(?:到账)?|现金奖励|奖励金到账|红包到账|返还到账)/.test(String(x.text||''))).sort((a,b)=>(b.score||0)-(a.score||0))[0];
 push('rebate',rebate,'收入','rebate',true);
 // A transfer already represents both account legs in one CSV transfer row; never duplicate it as two bills.
 let hints=records.length>=2?[{type:'compound',members:records.map((_,i)=>i),roles:records.map(r=>r.relationRole||'auto'),confidence:.82,source:'explicit-cash-events'}]:[];
 return {records,relationHints:hints}
}
function recognizeSingle(source,context={}){
 let text=cleanText(source),lines=linesOf(text),evidence=[],warnings=[];
 const note=detectDescription(lines,context,evidence);
 let platform=detectPlatform(text,lines,evidence),transfer=detectUnionPayTransfer(text,lines,context,evidence)||detectTransfer(text,lines,context,evidence),type=transfer?.type||detectType(text,evidence),amountInfo=detectAmounts(lines,evidence,warnings),date=detectDate(lines,context,evidence),merchant=transfer?field('',1,'transfer-no-merchant'):detectMerchant(lines,platform.value,evidence,context,!!note.value),account=transfer?.account||detectAccount(text,lines,platform.value,context,evidence),account2=transfer?.account2||field('',0,'account2-rules');
 if(platform.confidence<.6)warnings.push('支付平台识别置信度较低');
 if(type.confidence<.6)warnings.push('收支类型识别置信度较低，当前按支出预填');
 if(!amountInfo.amount.value&&amountInfo.amount.value!==0)warnings.push('未找到可靠的主金额');
 if(amountInfo.amount.confidence&&amountInfo.amount.confidence<.65)warnings.push('主金额置信度较低，请人工核对');
 if(!merchant.value&&!transfer)warnings.push('未可靠识别商家/交易对象');
 if(account.value&&!account.matched&&Array.isArray(context.accounts)&&context.accounts.length)warnings.push('识别到付款方式，但未匹配现有账户：'+account.suggested);
 if(amountInfo.amounts.refund!=null&&!transfer){if(type.value==='支出')type=field('收入',Math.max(type.confidence,.72),'refund-override',['退款金额']);amountInfo.amount=field(round2(amountInfo.amounts.refund),.9,'refund-amount',['退款金额']);evidence.push('退款金额存在：主金额采用退款金额')}
 let historyCategory=transfer?null:classifyDescription(lines,note.value,type.value,context,evidence);
 if(!transfer&&!note.value&&!historyCategory)historyCategory=categoryHistoryMatch(text,merchant.value,account.value,type.value,context,evidence);
 let category=historyCategory?.category||field('',0,transfer?'transfer-no-category':'history-category'),subcategory=historyCategory?.subcategory||field('',0,transfer?'transfer-no-category':'history-category');
 let amountHistoryMatched=false,historyPredictionMatched=false,historySuggestions=[];
 if(!transfer&&!note.value&&!historyCategory&&amountInfo.amount.confidence>=.65&&type.confidence>=.6&&!warnings.some(w=>w.includes('多个接近的主金额候选'))){
  let match=amountHistoryMatch(amountInfo.amount.value,type.value,account,context,evidence);
  if(match){
   if(!account.value||account.source==='platform-default')account={...field(match.account,.72,'history-exact-amount',['同金额历史账单']),matched:true,suggested:match.account,paymentMethod:account.paymentMethod||''};
   category=field(match.category,.72,'history-exact-amount',['同金额历史账单']);
   subcategory=field(match.subcategory,.72,'history-exact-amount',['同金额历史账单']);
   amountHistoryMatched=true
  }
 }
 if(!transfer&&!historyCategory&&!amountHistoryMatched&&type.confidence>=.6&&global.StarLedgerHistoryPredictor){
  historySuggestions=global.StarLedgerHistoryPredictor.predict({type:type.value,amount:amountInfo.amount.value,currency:'人民币',merchant:merchant.value,date:date.value,account:account.value,note:note.value},historyRows(context));
  let best=historySuggestions[0];
  if(best?.confidence==='高'&&(!note.value||best.reasons.includes('备注相似'))){
   category=field(best.category,.78,'history-similarity',best.reasons);
   subcategory=field(best.subcategory,.78,'history-similarity',best.reasons);
   let names=(context?.accounts||[]).map(x=>typeof x==='string'?x:x?.name);
   if(best.account&&names.includes(best.account)&&(!account.value||account.source==='platform-default'))account={...field(best.account,.75,'history-similarity',best.reasons),matched:true,suggested:best.account,paymentMethod:account.paymentMethod||''};
   historyPredictionMatched=true;evidence.push('历史相似账单预填：'+best.category+' / '+best.subcategory+' ← '+best.reasons.join('、'))
  }
 }
 let duplicate=duplicateHistoryMatch(date,amountInfo.amount.value,merchant.value,account.value,type.value,context,evidence,warnings);
 let result={
  version:VERSION,
  platform,
  type,
  amount:amountInfo.amount,
  amounts:amountInfo.amounts,
  merchant,
  // Preserve the product description independently of the merchant.
  note,
  account,
  account2,
  category,
  subcategory,
  date,
  duplicate,
  amountHistoryMatched,
  historyPredictionMatched,
  historySuggestions,
  warnings:[...new Set(warnings)],
  evidence:[...new Set(evidence)],
  debug:{lineCount:lines.length,normalizedLines:lines.slice(0,240),platformScores:platform.scores||{},typeScores:type.scores||{},paymentMethod:account.paymentMethod||'',accountSuggested:account.suggested||'',account2:account2.value||'',transfer:transfer?{source:transfer.rawSource,destination:transfer.rawDestination}:null,accountMatchKind:account.matchKind||'',accountMethodSource:account.methodSource||'',accountCandidates:account.candidates||[],categoryHistory:historyCategory?.debug||null,duplicate:duplicate||null}
 };
 let multi=rc12MultiRecords(result,text,lines,amountInfo,transfer);if(amountHistoryMatched)multi.records[0].amountHistoryMatched=true;if(historyPredictionMatched)multi.records[0].historyPredictionMatched=true;result.records=multi.records;result.relationHints=multi.relationHints;return result
}

function recognize(source,context={}){
 let doc=groupDocument(source,context);
 if(!doc.detected)return recognizeSingle(source,context);
 let parsed=doc.groups.map(g=>({group:g,result:recognizeSingle(groupSyntheticText(g,doc),context)})),first=parsed[0]?.result||recognizeSingle(source,context);
 let records=parsed.map(({group:g,result:r})=>({type:r.type,amount:r.amount,date:r.date,merchant:r.merchant,note:r.note,account:r.account,account2:r.account2,category:r.category,subcategory:r.subcategory,amountHistoryMatched:r.amountHistoryMatched,historyPredictionMatched:r.historyPredictionMatched,relationRole:'auto',needsConfirmation:!g.merchant||Number(r.amount?.confidence||0)<.6}));
 let summaries=parsed.map(({group:g,result:r},i)=>({index:i+1,date:g.date,signedAmount:g.signedAmount,merchant:g.merchant,type:r.type?.value||g.type,amount:r.amount?.value??g.amount,account:r.account?.value||'',category:r.category?.value||'',subcategory:r.subcategory?.value||'',warnings:r.warnings||[],source:g.source}));
 return {...first,version:VERSION,records,relationHints:[],warnings:[...new Set([`识别为${doc.pageType}，拆分 ${records.length} 笔`,...(first.warnings||[])])],evidence:[`文档分组：${doc.pageType} → ${records.length} 笔`,...(first.evidence||[])],documentGrouping:{detected:true,pageType:doc.pageType,platform:doc.platform,accountHint:doc.accountHint,lineCount:doc.lineCount,anchorCount:doc.anchorCount,signedAmountCount:doc.signedAmountCount,merchantCandidateCount:doc.merchantCandidateCount,groups:summaries},debug:{...(first.debug||{}),documentGrouping:{pageType:doc.pageType,groups:summaries}}}
}

global.StarLedgerRecognizer={meta:META,recognize,_test:{detectPlatform,detectType,amountCandidates,detectAmounts,detectDate,detectMerchant,detectAccount,detectTransfer,categoryHistoryMatch,duplicateHistoryMatch,historyVariants,rc12MultiRecords,groupDocument,groupSyntheticText,recognizeSingle}};
})(window);
