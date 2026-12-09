const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const wk=process.env.TEST_ENGINE==='webkit',browser=await(wk?webkit:chromium).launch(wk?{}:{executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 for(const width of [390,1280]){
  const p=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'}),errors=[];
  await p.route('https://api.frankfurter.dev/**',async route=>{await new Promise(r=>setTimeout(r,150));await route.fulfill({json:[{base:new URL(route.request().url()).searchParams.get('base').toUpperCase(),quote:'CNY',date:new URL(route.request().url()).searchParams.get('to'),rate:7.1}]})});
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(10000);
  await p.goto(process.env.TEST_URL||'http://127.0.0.1:4176');await p.waitForSelector('html[data-ready]');
  await p.evaluate(async()=>{const S=await import('./paper/domain/store.js'),F=await import('./paper/domain/fixture.js'),old=await S.read(),next=F.fixture();next.revision=old.revision+1;await S.write(next,old.revision)});
  await p.reload();await p.waitForSelector('html[data-ready]');
  const read=()=>p.evaluate(async()=>(await import('./paper/domain/store.js')).read()),before=await read();
  await p.locator(width<761?'.mobile-entry':'[data-action=entry]').first().click();
  await p.locator('[data-key="2"]').click();await p.locator('[data-draft=note]').fill('币种回归');
  await p.locator('.entry-more summary').click();
  assert.equal(await p.locator('.entry-more [data-draft=currency],.entry-more [data-draft=fxRate]').count(),0);
  const currency=p.getByRole('button',{name:'选择币种，当前人民币'});
  assert.ok((await currency.boundingBox()).width>=44);
  await currency.click();assert.equal(await p.locator('#dialog-title').textContent(),'币种与汇率');
  assert.equal(await p.locator('[data-draft=fxRate]').count(),0);
  assert.ok(await p.locator('[data-draft=currency] option').count()>16);
  await p.locator('[data-draft=currency]').selectOption('USD');
  await p.waitForFunction(()=>document.querySelector('[data-draft=fxRate]')?.value==='7.1');
  assert.match(await p.locator('#fx-status').textContent(),/参考日期/);
  await p.locator('[data-draft=fxRate]').fill('7.2');
  await p.getByRole('button',{name:'完成',exact:true}).click();
  await p.waitForTimeout(250); // A late automatic reply must not overwrite the manual value.
  assert.equal(await p.locator('.entry-currency').textContent(),'$');
  assert.equal(await p.locator('#entry-amount').inputValue(),'2');
  assert.equal(await p.locator('[data-draft=note]').inputValue(),'币种回归');
  assert.equal(await p.locator('.entry-more').getAttribute('open'),'');
  await p.locator('.entry-currency').click();assert.equal(await p.locator('[data-draft=fxRate]').inputValue(),'7.2');
  await p.locator('[data-draft=currency]').selectOption('EUR');assert.equal(await p.locator('[data-draft=fxRate]').inputValue(),'');
  await p.locator('[data-draft=currency]').selectOption('CNY');assert.equal(await p.locator('[data-draft=fxRate]').count(),0);
  // Escape from a child picker returns to the intact entry instead of discarding it.
  await p.keyboard.press('Escape');await p.waitForSelector('.entry-currency');
  assert.equal(await p.locator('.entry-currency').textContent(),'¥');
  await p.locator('.entry-currency').focus();await p.keyboard.press('Enter');
  await p.locator('[data-draft=currency]').selectOption('USD');await p.locator('[data-draft=fxRate]').fill('7.2');
  await p.getByRole('button',{name:'完成',exact:true}).click();
  await p.locator('[data-action=task-add]').click();
  await p.locator('[data-key="3"]').click();await p.locator('.entry-currency').click();
  await p.locator('[data-draft=currency]').selectOption('CNY');await p.getByRole('button',{name:'完成',exact:true}).click();
  await p.locator('[data-action=task-prev]').click();assert.equal(await p.locator('.entry-currency').textContent(),'$');
  assert.deepEqual((await read()).rows,before.rows);
  await p.locator('#dialog [data-action=save-entry]').first().click();await p.waitForSelector('#dialog:not([open])',{state:'attached'});
  const after=await read(),saved=after.rows.find(r=>r.note==='币种回归');assert.equal(after.rows.length,before.rows.length+2);
  assert.equal(saved.currency,'美元');assert.equal(JSON.parse(saved.extras).fx.rate,7.2);
  await p.locator(`[data-entry="${saved.id}"]:visible`).first().click();
  // The record detail uses the existing edit action.
  await p.locator('[data-action=edit-record]').click();
  assert.equal(await p.locator('.entry-currency').textContent(),'$');await p.locator('.entry-currency').click();
  assert.equal(await p.locator('[data-draft=currency]').inputValue(),'USD');assert.equal(await p.locator('[data-draft=fxRate]').inputValue(),'7.2');
  // Date changes re-query; failed requests can be retried, and saved automatic metadata survives editing.
  await p.getByRole('button',{name:'完成',exact:true}).click();
  await p.locator('.entry-more summary').click();
  await p.locator('[data-draft=date]').fill('2026-11-29T12:00');
  await p.locator('.entry-currency').click();
  await p.waitForFunction(()=>document.querySelector('[data-draft=fxRate]')?.value==='7.1');
  assert.match(await p.locator('#fx-status').textContent(),/2026-11-29/);
  await p.route('https://api.frankfurter.dev/**',route=>route.fulfill({status:503,body:'unavailable'}));
  await p.locator('[data-action=lookup-fx]').click();
  await p.waitForFunction(()=>document.querySelector('#fx-status')?.textContent.includes('获取失败'));
  assert.equal(await p.locator('[data-draft=fxRate]').inputValue(),'7.1');
  await p.unroute('https://api.frankfurter.dev/**');
  await p.route('https://api.frankfurter.dev/**',route=>route.fulfill({json:[{base:'USD',quote:'CNY',date:'2026-11-27',rate:7.3}]}));
  await p.locator('[data-action=lookup-fx]').click();
  await p.waitForFunction(()=>document.querySelector('[data-draft=fxRate]')?.value==='7.3');
  await p.getByRole('button',{name:'完成',exact:true}).click();
  await p.locator('#dialog [data-action=save-entry]').first().click();
  await p.waitForSelector('#dialog:not([open])',{state:'attached'});
  const auto=(await read()).rows.find(r=>r.id===saved.id);
  assert.deepEqual(JSON.parse(auto.extras).fx,{rate:7.3,date:'2026-11-27',source:'Frankfurter',quote:'CNY'});
  assert.deepEqual(errors,[]);await p.close();
 }
 await browser.close();console.log('PASS entry currency: symbol click/keyboard, child back, CNY/USD/EUR, FX reset, more fields, draft isolation, save and edit at mobile/desktop widths');
})().catch(e=>{console.error(e);process.exit(1)});
