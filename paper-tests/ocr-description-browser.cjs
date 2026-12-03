const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const wk=process.env.TEST_ENGINE==='webkit',browser=await(wk?webkit:chromium).launch(wk?{}:{executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const p=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(process.env.TEST_URL||'http://127.0.0.1:4176');await p.waitForSelector('html[data-ready]');
 await p.evaluate(async()=>{const S=await import('./paper/domain/store.js'),F=await import('./paper/domain/fixture.js'),old=await S.read(),next=F.fixture();next.rows=[];next.prefs.categories={支出:{购物:['日用品'],餐饮:['正餐']}};next.revision=old.revision+1;await S.write(next,old.revision)});
 await p.reload();await p.waitForSelector('html[data-ready]');
 const receipt=fs.readFileSync('paper-tests/fixtures/alipay-batteries.txt','utf8');
 await p.evaluate(text=>location.hash='#ocr='+encodeURIComponent(text),receipt);
 await p.waitForSelector('#entry-amount');
 assert.equal(await p.locator('#entry-amount').inputValue(),'20.99');
 assert.equal(await p.locator('[data-draft=note]').inputValue(),'20.99元40粒包邮小米原装7号碱性电池');
 assert.match(await p.locator('[data-action=pick-category]').textContent(),/购物.*日用品/);
 const read=()=>p.evaluate(async()=>(await import('./paper/domain/store.js')).read());assert.equal((await read()).rows.length,0);
 await p.reload();await p.waitForSelector('#entry-amount');assert.equal(await p.locator('[data-draft=note]').inputValue(),'20.99元40粒包邮小米原装7号碱性电池');
 await p.locator('[data-action=save-entry]').first().click();await p.waitForSelector('#dialog:not([open])',{state:'attached'});
 const state=await read();assert.equal(state.rows.length,1);assert.equal(state.rows[0].category,'购物');assert.equal(state.rows[0].subcategory,'日用品');assert.match(state.rows[0].note,/碱性电池/);assert.deepEqual(errors,[]);
 console.log('PASS OCR description + category handoff, reload recovery, explicit save ('+(wk?'WebKit':'Chromium')+')');await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
