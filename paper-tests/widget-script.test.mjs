import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../paper/scriptable/StarLedgerWidget.js',import.meta.url),'utf8');
const summary={format:'starledger-widget',version:1,backedUpAt:'2026-11-15T10:30:00Z',ledgers:[{name:'生活',period:{start:'2026-11-01',end:'2026-12-01',label:'2026-11'},net:28650,assets:30000,expense:3280,budget:5000,budgetSpent:3280,budgetLeft:1720}]};
async function run({family='small',status=200,offline=false,cache=null,configure=false,remote=summary,reload=null,local=null}={}){
 const labels=[],links=[],files=new Map(),cfg={endpoint:'https://example.test/widget',token:'a'.repeat(64),siteUrl:'https://example.test/',ledger:'生活',metric:'net',cacheId:'test'},key='starledger.widget.v1.Test';
 if(cache)files.set('/docs/starledger-widget-test.json',JSON.stringify(cache));
 class Stack{presentSmall(){output="small"}presentMedium(){output="medium"}set url(value){links.push(value)}addText(s){labels.push(s);return{rightAlignText(){},centerAlignText(){}}}addStack(){return new Stack()}addSpacer(){}layoutVertically(){}centerAlignContent(){}setPadding(){}}
 class Color{static dynamic(a){return a}}class Size{constructor(w,h){this.width=w;this.height=h}}
 let output;
 const context={args:{queryParameters:{reload}},console,Date,JSON,Number,String,Error,Map,Color,Size,Font:{systemFont(){},regularSystemFont(){},mediumSystemFont(){},semiboldSystemFont(){},boldSystemFont(){}},Device:{isUsingDarkAppearance:()=>false},config:{runsInWidget:!reload,widgetFamily:family},Script:{name:()=> 'Test',setWidget:w=>output=w,complete(){}},Keychain:{contains:()=>!configure,get:()=>JSON.stringify(cfg)},FileManager:{local:()=>({documentsDirectory:()=>'/docs',joinPath:(a,b)=>a+'/'+b,fileExists:p=>files.has(p),readString:p=>files.get(p),writeString:(p,v)=>files.set(p,v),remove:p=>files.delete(p)})},ListWidget:Stack,DateFormatter:class{string(){return '11/15 10:30'}},Request:class{constructor(){this.response={statusCode:status}}async loadString(){if(offline)throw Error('offline');return JSON.stringify(remote)}}};
 vm.createContext(context);await vm.runInContext('(async()=>{'+source.replace('const LOCAL_WIDGET_CONFIG = null;','const LOCAL_WIDGET_CONFIG = '+JSON.stringify(local)+';')+'})()',context);return{labels,links,files,output};
}
test('small and medium show backed-up numbers, medium adds remaining budget',async()=>{
 const a=await run(),b=await run({family:'medium'});assert.ok(a.output);assert.ok(a.labels.join('').includes('¥28,650'));assert.ok(a.labels.join('').includes('¥3,280'));assert.equal(a.labels.includes('剩余'),false);assert.ok(b.labels.includes('剩余预算')||b.labels.includes('本月支出'));const home='https://example.test/#widget-home='+encodeURIComponent('生活');
 assert.deepEqual(a.links,[home]);assert.ok(!a.labels.includes('↻ 刷新'));
 assert.deepEqual(b.links,[home,'scriptable:///run?scriptName=Test&reload=medium',home.replace('widget-home','widget-entry'),home]);
 assert.ok(b.labels.includes('↻ 刷新')&&b.labels.includes('＋ 记一笔')&&b.labels.includes('打开账本 ↗'));
});
test('offline cache is explicit; revoked credentials clear it; fresh install never invents amounts',async()=>{
 const a=await run({offline:true,cache:summary});assert.ok(a.labels.some(l=>l.startsWith('离线')));
 const b=await run({status:401,cache:summary});assert.equal(b.files.size,0);assert.ok(b.labels.some(l=>l.includes('连接已失效')));assert.equal(b.labels.includes('¥28,650'),false);
 const c=await run({configure:true});assert.ok(c.labels.includes('请先连接星账本'));assert.equal(c.labels.some(l=>l.includes('¥')),false);
});

test('generated script applies embedded settings and follows newer remote display config',async()=>{
 const local={small:{title:'本地样式',items:[{key:'assets',label:'我的存款'}]}},a=await run({local});assert.ok(a.labels.includes('本地样式'));assert.ok(a.labels.includes('我的存款'));
 const remote=structuredClone(summary);remote.ledgers[0].config={small:{title:'云端更新',items:[{key:'expense',label:'本月花销'}]}};
 const b=await run({local,remote});assert.ok(b.labels.includes('云端更新'));assert.ok(b.labels.includes('本月花销'));assert.equal(b.labels.includes('本地样式'),false);
 const corrupt={...remote,version:99};const c=await run({remote:corrupt,cache:summary});assert.ok(c.labels.some(l=>l.includes('离线')));
});
test('reload fetches before preview and exposes an old backup even when timestamps are hidden',async()=>{
 const remote={...summary,backedUpAt:'2020-01-02T03:04:00Z'};
 for(const reload of ['small','medium']){
  const r=await run({reload,remote,cache:summary});
  assert.equal(r.output,reload);
  assert.ok(r.labels.includes('备份 01-02 03:04 UTC'));
  assert.deepEqual(JSON.parse([...r.files.values()][0]),remote);
 }
 assert.ok((await run({remote})).labels.includes('备份 01-02 03:04 UTC'));
});
