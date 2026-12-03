import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const output='tmp/instagram-timeline-review',dir='tmp/instagram-timeline-preview';fs.mkdirSync(output,{recursive:true});
const links=[...fs.readFileSync('dist/index.html','utf8').matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map(m=>m[0]).join('');
const html=`<!doctype html><html lang="fa" dir="rtl"><head><meta name="viewport" content="width=device-width, initial-scale=1">${links}<link rel="stylesheet" href="/instagram-test/entry.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/instagram-test/entry.js"></script></body></html>`;
const browser=await chromium.launch({headless:true});
const errors=[];
try{
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
 await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:'http://127.0.0.1:5189'});
 await context.route('**/instagram-test/**',route=>{
  const name=path.basename(new URL(route.request().url()).pathname);
  if(name==='index.html')return route.fulfill({contentType:'text/html',body:html});
  if(name==='profile.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#55799b"/></svg>'});
  if(!/^[-\w]+\.(?:js|css)$/.test(name))return route.abort();
  return route.fulfill({contentType:name.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(path.join(dir,name))});
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5189/instagram-test/index.html');await page.locator('#load').click();await page.locator('#latest').waitFor();
 await page.waitForTimeout(300);
 const initial=await page.locator('#viewport').evaluate(el=>({top:el.scrollTop,bottom:el.getBoundingClientRect().bottom,latest:el.querySelector('#latest').getBoundingClientRect().bottom,windowY:window.scrollY}));
 assert.ok(Math.abs(initial.top)<2,'The first rendered page starts at the newest message without scrolling');
 assert.ok(initial.latest<=initial.bottom+1&&initial.latest>initial.bottom-50,'The last message is visible from first paint');assert.equal(initial.windowY,0,'Loading does not scroll the document');
 const caption=page.getByRole('button',{name:'نمایش کپشن'});await caption.tap();
 await page.getByRole('button',{name:'کپی کپشن'}).tap();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'بند اول کپشن\n\nبند دوم با فاصله‌گذاری درست');
 await page.getByRole('button',{name:'دریافت دوبارهٔ رسانه'}).last().tap();assert.equal(await page.locator('#refresh-count').textContent(),'1');
 assert.equal(await page.getByRole('link',{name:'مشاهده ریل در اینستاگرام',exact:true}).getAttribute('href'),'https://www.instagram.com/reel/example/');
 await page.screenshot({path:output+'/mobile.png'});
 await page.locator('#viewport').evaluate(el=>{el.scrollTop=-el.scrollHeight;});await page.locator('#older').click();
 const oldest=await page.locator('#viewport').evaluate(el=>({top:el.scrollTop,windowY:window.scrollY}));assert.ok(oldest.top<0);assert.equal(oldest.windowY,0);
 await page.getByRole('link',{name:'@example.user'}).waitFor();await page.getByRole('button',{name:'نمایش عکس پروفایل مخاطب'}).click();
 await page.locator('.ant-image-preview-img').waitFor();await page.screenshot({path:output+'/profile-preview.png'});await page.keyboard.press('Escape');
 await page.setViewportSize({width:320,height:720});await page.screenshot({path:output+'/narrow-mobile.png'});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'No horizontal document overflow on a narrow phone');
 assert.deepEqual(errors,[]);fs.writeFileSync(output+'/checks.json',JSON.stringify({initial,older:oldest,errors},null,2));
}finally{await browser.close();}
