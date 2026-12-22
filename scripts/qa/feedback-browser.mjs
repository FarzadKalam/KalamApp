import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || pathToFileURL(path.resolve('tmp/ui-review/node_modules/playwright/index.mjs')).href);
const output = 'tmp/feedback-review';
fs.mkdirSync(output, { recursive: true });
const dir = process.env.FEEDBACK_PREVIEW_DIR || 'tmp/feedback-preview';
const origin = 'http://127.0.0.1:5189';
const builtIndex = fs.readFileSync('dist/index.html', 'utf8');
const links = [...builtIndex.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map(match => match[0]).join('');
const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta name="viewport" content="width=device-width, initial-scale=1">${links}<link rel="stylesheet" href="/feedback-test/entry.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/feedback-test/entry.js"></script></body></html>`;
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_BROWSER === 'chromium' ? {} : { channel: 'msedge' }), headless: true });
const errors = [];
let page;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, hasTouch:true, locale: 'fa-IR', serviceWorkers: 'block', reducedMotion: 'no-preference' });
  await context.route('**/feedback-test/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/index.html')) return route.fulfill({ contentType: 'text/html', body: html });
    const basename = path.basename(pathname);
    if (!/^[-\w]+\.(js|css)$/.test(basename)) return route.abort();
    return route.fulfill({ contentType: basename.endsWith('.css') ? 'text/css' : 'text/javascript', body: fs.readFileSync(path.join(dir, basename)) });
  });
  page = await context.newPage();
  const dismissAll = async () => {
    while (await page.locator('[data-sileo-toast]').count()) {
      const toast = page.locator('[data-sileo-toast]').first();
      await toast.focus();
      await toast.press('Escape');
    }
  };
  page.on('pageerror', error => errors.push(error.message));
  const scripts = [];
  page.on('request', request => { if (request.url().endsWith('.js')) scripts.push(request.url()); });
  await page.goto(`${origin}/feedback-test/index.html`, { waitUntil: 'networkidle' });
  assert.ok(!scripts.some(url => /FeedbackViewport-/.test(url)), 'The Sileo renderer is not loaded while idle');
  // First entry of the session auto-opens the notification popover once;
  // after minimizing, route changes and incoming items must keep the bell orb compact.
  const minimizeBtn = page.getByRole('button', { name: 'کوچک کردن پنجره' });
  const dock = page.getByRole('button', { name: 'نمایش اعلان‌ها' });
  if (await minimizeBtn.count() > 0) {
    await minimizeBtn.click();
  } else {
    await dock.waitFor();
    assert.ok(!scripts.some(url => /NotificationOverlayPanel-/.test(url)), 'The inbox panel is not loaded while compact');
    await dock.click();
    await minimizeBtn.click();
  }
  await dock.waitFor();
  assert.ok((await dock.boundingBox()).width < 120, 'Compact bell orb stays small');
  await page.getByRole('button', { name: 'جابجایی صفحه' }).click();
  await dock.waitFor();
  assert.equal(await page.getByRole('button', { name: 'کوچک کردن پنجره' }).count(), 0);
  await page.getByRole('button', { name: 'اعلان تازه', exact: true }).click();
  await dock.waitFor();
  assert.equal(await page.getByRole('button', { name: 'کوچک کردن پنجره' }).count(), 0, 'New notifications do not expand the panel');
  await page.locator('[data-sileo-toast]').filter({ hasText: 'اعلان تازه' }).waitFor();
  await dismissAll();
  const checkDismissLayout=async toast=>{
    const result=await toast.evaluate(el=>{
      const title=el.querySelector('[data-sileo-header-inner][data-layer="current"] [data-sileo-title]').getBoundingClientRect();
      const close=el.querySelector('[data-sileo-dismiss]');const box=close.getBoundingClientRect();
      const center=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
      const pill=el.querySelector('[data-sileo-pill]');
      return {gap:title.left-box.right,visible:Number(getComputedStyle(close).opacity)>0,hit:!!center?.closest('[data-sileo-dismiss]'),fill:pill.getAttribute('fill'),rects:el.querySelectorAll('[data-sileo-svg] [data-sileo-pill],[data-sileo-svg] [data-sileo-body]').length};
    });
    assert.ok(result.gap>=4,'The RTL close control has separate space beside the title');
    assert.ok(result.visible&&result.hit,'The close control is visible and reachable without hover');
    assert.equal(result.rects,2,'Retain the original Sileo pill and morphing body');
    assert.ok(['#171717','#ffffff'].includes(result.fill),'Preserve the original day/night Sileo surface');
  };
  const checkLongTitle=async()=>{
    await page.getByRole('button',{name:'نمایش هشدار طولانی',exact:true}).click();
    const toast=page.locator('[data-sileo-toast]').filter({hasText:'برای ادامهٔ ثبت این اطلاعات'});
    await toast.waitFor();await page.waitForTimeout(650);
    const title=await toast.locator('[data-sileo-header-inner][data-layer="current"] [data-sileo-title]').textContent();
    assert.ok(await toast.locator('[data-sileo-title]').evaluate(el=>el.scrollWidth>el.clientWidth),'Fixture exercises a genuinely truncated title');
    await checkDismissLayout(toast);
    const header=toast.locator('[data-sileo-header-inner][data-layer="current"]');
    if(page.viewportSize().width<=320)await header.tap();else await header.click();
    await toast.locator('[data-sileo-content][data-visible="true"]').waitFor();
    assert.equal(await toast.locator('[data-sileo-full-title]').textContent(),title,'Click/tap reveals the entire original title');
    await page.mouse.move(0,0);await page.waitForTimeout(4200);
    assert.equal(await toast.count(),1,'Reading the full message pauses its four-second expiration');
    assert.equal(await toast.getAttribute('data-expanded'),'true','Moving the pointer away does not hide a clicked message');
    await toast.getByRole('button',{name:'بستن پیام',exact:true}).click();
    assert.equal(await toast.count(),0,'The close control dismisses without activating another action');
  };
  await checkLongTitle();
  for (const mode of ['light', 'dark']) {
    if (mode === 'dark') await page.getByRole('button', { name: 'تغییر روز و شب' }).click();
    await page.getByRole('button', { name: 'نمایش پیام سرنخ' }).click();
    const toast = page.locator('[data-sileo-toast]').filter({ hasText: 'سرنخ فروش ثبت شد' });
    await toast.locator('[data-sileo-header]').hover();
    await toast.locator('[data-sileo-content][data-visible="true"]').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-sileo-content][data-visible="true"]')].every(el => Number(getComputedStyle(el).opacity) >= .99));
    await page.waitForTimeout(650); // Capture the finished upstream spring shape.
    await checkDismissLayout(toast);
    assert.ok(await toast.locator('[data-sileo-header-inner][data-layer="current"] [data-sileo-title]').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'A short title must retain its natural width beside the close control');
    const toastBox = await toast.boundingBox();
    assert.ok(await page.evaluate(({ x, y }) => !document.elementFromPoint(x, y)?.closest('[data-sileo-toast]'), { x: toastBox.x + 2, y: toastBox.y + 2 }), 'Transparent margins must not block the page beneath');
    assert.equal(await toast.getByRole('button', { name: 'ثبت فعالیت', exact: true }).count(), 1);
    assert.equal(await toast.getByRole('button', { name: 'تماس', exact: true }).count(), 1);
    assert.equal(await toast.getByRole('button', { name: 'ارسال پیام', exact: true }).count(), 1);
    assert.ok(await toast.locator('[data-sileo-description]').evaluate(el => getComputedStyle(el).color === (document.querySelector('main').style.background === 'rgb(16, 24, 40)' ? 'rgb(82, 82, 82)' : 'rgb(212, 212, 212)')), 'Day/night description contrast follows app theme');
    assert.ok(await toast.evaluate(el => {
      const title = el.querySelector('[data-sileo-title]');
      const badge = el.querySelector('[data-sileo-badge]');
      return getComputedStyle(title).color !== getComputedStyle(el.querySelector('[data-sileo-description]')).color && getComputedStyle(badge).backgroundColor !== 'rgba(0, 0, 0, 0)';
    }), 'Preserve the upstream colored title and soft state badge');
    await page.screenshot({ path: `${output}/${mode}-desktop.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await toast.locator('[data-sileo-header]').hover();
    await page.waitForTimeout(650);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: `${output}/${mode}-mobile.png` });
    await toast.getByRole('button', { name: 'ثبت فعالیت', exact: true }).focus();
    await page.mouse.move(0, 0);
    assert.equal(await toast.getAttribute('data-expanded'), 'true', 'Leaving with the pointer must not collapse a keyboard-focused action');
    await toast.getByRole('button', { name: 'ثبت فعالیت', exact: true }).click();
    await page.getByRole('group', { name: 'فرم فعالیت آمادهٔ تکمیل است', exact: true }).waitFor();
    await dismissAll();
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await page.setViewportSize({width:320,height:740});
  await checkLongTitle();
  await page.getByRole('button',{name:'نمایش متن قابل پیمایش',exact:true}).click();
  const scrollToast=page.locator('[data-sileo-toast]').filter({hasText:'راهنمای کامل اعلان'});
  await scrollToast.locator('[data-sileo-content][data-visible="true"]').waitFor();
  const text=scrollToast.locator('.app-feedback-description');
  await page.waitForTimeout(650);
  const textBox=await text.boundingBox(),touch=await context.newCDPSession(page);
  const touchX=textBox.x+textBox.width/2,touchY=textBox.y+textBox.height*.85;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchX,y:touchY}]});
  for(const distance of [20,40,65,90]){
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:touchX,y:touchY-distance}]});
    await page.waitForTimeout(25);
  }
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForFunction(()=>document.querySelector('.app-feedback-description')?.scrollTop>0);
  await text.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.ok(await text.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1),'The end of a long description is reachable');
  assert.equal(await scrollToast.count(),1,'Scrolling text must not dismiss the message');
  await page.screenshot({path:`${output}/dark-mobile-full-text.png`});
  await dismissAll();await page.setViewportSize({width:1280,height:900});
  await page.getByRole('button', { name: 'نمایش پیام انصراف' }).click();
  await page.getByRole('button', { name: 'انصراف', exact: true }).click();
  await page.getByRole('group', { name: 'عملیات لغو شد', exact: true }).waitFor();
  await dismissAll();
  await page.getByRole('button', { name: 'نمایش اعلان پیشرفته' }).click();
  await page.locator('.ant-notification-notice').filter({ hasText: 'اعلان پیشرفتهٔ آزمایشی' }).waitFor();
  await page.getByRole('button', { name: 'تعویض سازمان آزمایشی' }).click();
  await page.locator('.ant-notification-notice').filter({ hasText: 'اعلان پیشرفتهٔ آزمایشی' }).waitFor({ state: 'hidden' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'نمایش پیام سرنخ' }).click();
  await page.locator('[data-sileo-content][data-visible="true"]').waitFor();
  assert.ok(await page.locator('[data-sileo-content]').evaluate(el => getComputedStyle(el).transitionDuration === '0s'), 'Reduced motion removes content transitions');
  assert.equal(await page.locator('[data-sileo-svg] > g').getAttribute('filter'), null, 'Reduced motion bypasses SVG blur');
  await dismissAll();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'ارسال هم‌زمان پیام‌ها' }).click();
  assert.ok(await page.locator('[data-sileo-toast]').count() <= 3, 'A burst cannot create an unbounded animation queue');
  const frameSample = await page.evaluate(async () => {
    const samples = [];
    let previous = performance.now();
    for (let frame = 0; frame < 90; frame++) {
      const now = await new Promise(resolve => requestAnimationFrame(resolve));
      samples.push(now - previous); previous = now;
    }
    samples.sort((a, b) => a - b);
    return { frameCount: samples.length, p95FrameMs: samples[Math.floor(samples.length * .95)], maxFrameMs: samples.at(-1) };
  });
  await page.waitForFunction(() => document.querySelectorAll('[data-sileo-toast]').length === 0);
  assert.equal(await page.locator('.app-feedback-viewport').count(), 0, 'No visual renderer remains active after messages expire');
  const files = fs.readdirSync('dist/assets').filter(file => /^FeedbackViewport-.*\.js$/.test(file));
  assert.ok(files.length > 0);
  const budget = files.map(file => ({ file, gzipBytes: gzipSync(fs.readFileSync(`dist/assets/${file}`)).length }));
  assert.ok(budget.every(file => file.gzipBytes <= 20000), 'The lazy renderer stays below 20 KB gzip');
  fs.writeFileSync(`${output}/checks.json`, JSON.stringify({ errors, rendererBudget: budget, maxVisible: 3, frameSample, scripts }, null, 2));
  assert.deepEqual(errors, []);
  console.log('PASS: compact persistent overlay; lazy renderer/panel; Persian actions; day/night; mobile; bounded burst; idle teardown; renderer budget.');
} catch (error) {
  console.log('Browser errors:', errors);
  if (page) { console.log('Page:', (await page.locator('body').innerText()).slice(0, 1200)); await page.screenshot({ path: `${output}/failure.png` }).catch(() => undefined); }
  console.log(error); throw error;
} finally { await browser.close(); }
