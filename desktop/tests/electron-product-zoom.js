'use strict';
// Actual product zoom UI fixture only; separate future reviewed QA workflow.
// No local or real-profile run. Native capability gate already passed; this
// fixture tests product wiring, ownership, controls and fresh guest defaults.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {app,BrowserWindow,webContents}=require('electron');
let stage='GUARD',done=false,watchdog;
function output(line){try{fs.writeSync(1,line+'\n')}catch{console.log(line)}}
function mark(next){stage=next;output('PRODUCT_ZOOM_STAGE_'+next);}
function finish(code){if(done)return;done=true;clearTimeout(watchdog);try{if(server){server.closeAllConnections();server.close();}}catch{}output(code===0?'PRODUCT_ZOOM_NATIVE_PASS':'PRODUCT_ZOOM_FAIL_STAGE_'+stage);app.exit(code);}
mark('GUARD');process.on('uncaughtException',()=>finish(1));process.on('unhandledRejection',()=>finish(1));
const guard={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Windows',RUNNER_ARCH:'X64',GITHUB_REPOSITORY:'boxtimur003-collab/nova-browser',GITHUB_REF:'refs/heads/qa/timurbrowser-visual-vault-native-dec24',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',TIMUR_PRODUCT_ZOOM_GUARD:'verified-hosted-product-zoom-v1'};
assert.equal(process.platform,'win32');assert.equal(process.versions.electron,'45.8.2');
for(const [key,value] of Object.entries(guard))assert.equal(process.env[key],value,'hosted fixture guard '+key);
assert.match(process.env.GITHUB_SHA||'',/^[0-9a-f]{40}$/);assert.equal(process.env.TIMUR_PRODUCT_ZOOM_SOURCE_SHA,process.env.GITHUB_SHA);
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||''));
const parent=path.resolve(process.env.RUNNER_TEMP),parentStat=fs.lstatSync(parent);
assert.ok(parentStat.isDirectory()&&!parentStat.isSymbolicLink());
const qaRoot=fs.mkdtempSync(path.join(parent,'timurbrowser-product-zoom-'));
assert.equal(path.dirname(qaRoot).toLowerCase(),parent.toLowerCase());
assert.equal(fs.realpathSync.native(qaRoot).toLowerCase(),path.join(fs.realpathSync.native(parent),path.basename(qaRoot)).toLowerCase());mark('SYNTHETIC_ROOT');
app.setPath('appData',qaRoot);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
assert.equal(app.commandLine.hasSwitch('no-sandbox'),false);
let server;server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end('<!doctype html><meta charset="utf-8"><title>Synthetic zoom test</title><p>Local test page.</p>');});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=14000){
 const end=Date.now()+timeout;let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await sleep(100);}
 throw Error('Timed out: '+label+(last?': '+last.message:''));
}
watchdog=setTimeout(()=>finish(1),120000);
const same=(actual,expected)=>Math.abs(actual-expected)<0.001;
async function run(){
 mark('WINDOW');
 const win=await until(()=>BrowserWindow.getAllWindows()[0],'main window');win.show();win.focus();
 assert.ok(path.resolve(app.getPath('userData')).toLowerCase().startsWith(path.resolve(qaRoot).toLowerCase()+path.sep));
 await until(()=>win.isVisible()&&win.isFocused(),'visible focused window');
 const chrome=win.webContents,ui=src=>chrome.executeJavaScript(src,true);
 await until(()=>ui("!!document.querySelector('.tab.active')"),'chrome');
 await until(()=>ui("cur()?.ready===true&&!cur()?.mainPending&&!cur()?.failed&&isStart(cur()?.committedUrl)"),'initial local start committed');
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const base='http://127.0.0.1:'+server.address().port;
 async function guest(){
  const wc=await until(async()=>{const id=await ui("document.querySelector('webview.active')?.getWebContentsId()");const w=webContents.fromId(id);return w&&!w.isDestroyed()&&w.getURL()?w:null;},'active guest');
  assert.equal(wc.hostWebContents,chrome,'exact native owner');assert.equal(wc.getZoomMode(),'isolated');return wc;
 }
 async function go(url){
  await until(()=>ui("cur()?.ready===true&&!cur()?.mainPending&&!cur()?.failed"),'current guest ready before zoom navigation');
  await ui(`{const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}`);
  const wc=await guest();await until(async()=>!wc.isLoadingMainFrame()&&wc.getURL()===url&&await ui("document.querySelector('#siteinfo').title.startsWith('HTTP —')"),'confirmed local navigation');return wc;
 }
 async function menu(expected){
  await ui("document.querySelector('#mainmenu').click()");
  await until(async()=>await ui("document.querySelector('.zoom-reset')?.textContent")===expected,'native zoom menu value');
 }
 async function clickZoom(action,value){
  await ui(`document.querySelector(${JSON.stringify(action)}).click()`);
  await until(async()=>await ui("document.querySelector('.zoom-reset')?.textContent")===value,'native menu control');
 }
 const closeMenu=()=>ui("document.querySelector('.menu').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 const settled=()=>until(()=>ui("document.querySelector('.zoom-row')?.getAttribute('aria-busy')==='false'"),'native zoom request settled');
 async function newMode(label,mode){
  await ui("document.querySelector('#mainmenu').click()");
  await ui(`[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()===${JSON.stringify(label)}).click()`);
  await until(()=>ui(`document.querySelector('.tab.active')?.classList.contains(${JSON.stringify(mode)})`),'new mode');return go(base+'/same');
 }
 mark('MENU');
 const a=await go(base+'/same'),dpr=await a.executeJavaScript('devicePixelRatio');
 await menu('100%');await clickZoom('.zoom-controls button:last-child','110%');await clickZoom('.zoom-controls button:last-child','125%');
 assert.ok(same(a.getZoomFactor(),1.25));await until(async()=>Math.abs((await a.executeJavaScript('devicePixelRatio'))/dpr-1.25)<.02,'native rendered zoom');
 mark('ACTUAL_BOUNDS');
 for(const value of ['150%','175%','200%']){await clickZoom('.zoom-controls button:last-child',value);await settled();}
 await clickZoom('.zoom-controls button:last-child','200%');await settled();assert.ok(same(a.getZoomFactor(),2));
 for(const value of ['175%','150%','125%','110%','100%','90%','80%','67%','50%']){await clickZoom('.zoom-controls button:first-child',value);await settled();}
 await clickZoom('.zoom-controls button:first-child','50%');await settled();assert.ok(same(a.getZoomFactor(),.5));
 await clickZoom('.zoom-reset','100%');await settled();await clickZoom('.zoom-controls button:last-child','110%');await clickZoom('.zoom-controls button:last-child','125%');await settled();assert.ok(same(a.getZoomFactor(),1.25));
 await closeMenu();
 mark('PEERS');
 await ui("document.querySelector('#newtab').click()");await until(()=>ui("document.querySelectorAll('.tab.normal').length===2"),'second ordinary');
 const b=await go(base+'/same');await menu('100%');assert.ok(same(a.getZoomFactor(),1.25));await closeMenu();
 const c=await newMode('Инкогнито','incognito');await menu('100%');await clickZoom('.zoom-controls button:first-child','90%');await closeMenu();
 const d=await newMode('Новый профиль Ultra','ultra');await menu('100%');await closeMenu();
 assert.ok(same(a.getZoomFactor(),1.25)&&same(b.getZoomFactor(),1)&&same(c.getZoomFactor(),.9)&&same(d.getZoomFactor(),1));
 await ui("document.querySelector('.tab.normal').click()");assert.equal((await guest()).id,a.id);
 await go(base+'/other');await menu('125%');await clickZoom('.zoom-reset','100%');await closeMenu();
 mark('KEYBOARD');
 a.focus();a.sendInputEvent({type:'keyDown',keyCode:'=',modifiers:['control']});a.sendInputEvent({type:'keyUp',keyCode:'=',modifiers:['control']});
 await until(()=>same(a.getZoomFactor(),1.1),'native Ctrl+equals');
 a.sendInputEvent({type:'keyDown',keyCode:'0',modifiers:['control']});a.sendInputEvent({type:'keyUp',keyCode:'0',modifiers:['control']});
 await until(()=>same(a.getZoomFactor(),1),'native Ctrl+0');
 await ui("document.querySelector('#siteinfo').click()");await until(()=>ui("!!document.querySelector('.modal')"),'visible modal');
 chrome.sendInputEvent({type:'keyDown',keyCode:'=',modifiers:['control']});chrome.sendInputEvent({type:'keyUp',keyCode:'=',modifiers:['control']});
 await sleep(300);assert.ok(same(a.getZoomFactor(),1));await ui("document.querySelector('.modal .primary').click()");
 mark('FRESH_GUEST');
 await menu('100%');await clickZoom('.zoom-controls button:last-child','110%');await closeMenu();
 await ui("document.querySelector('.tab.active .tx').click()");await until(()=>a.isDestroyed(),'old guest closed');
 await ui("document.querySelector('#mainmenu').click()");
 await ui("[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()==='Вернуть закрытую вкладку').click()");
 await until(async()=>await ui("document.querySelector('#addr').value")===base+'/other','reopened ordinary');
 const replacement=await guest();await until(()=>!replacement.isLoadingMainFrame(),'reopened guest committed');await menu('100%');assert.ok(same(replacement.getZoomFactor(),1));
 assert.equal(await ui("Object.values(localStorage).some(x=>x.includes('zoomFactor')||x.includes('zoomLevel')||x.includes('zoomPercent'))"),false);
 assert.ok(same(b.getZoomFactor(),1)&&same(c.getZoomFactor(),.9)&&same(d.getZoomFactor(),1));
 mark('COMPLETE');
 finish(0);
}
require('../main.js');
app.whenReady().then(run).catch(()=>finish(1));
