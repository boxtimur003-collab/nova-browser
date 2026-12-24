'use strict';
// Actual Electron GUI smoke on a fresh synthetic profile. Never open external
// sites, never use real passwords/cookies, never disable TLS checks or sandbox.
const {app,BrowserWindow,webContents}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const qaRoot=fs.mkdtempSync(path.join(os.tmpdir(),'timurbrowser-qa-'));
app.setPath('appData',qaRoot);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
assert.equal(app.commandLine.hasSwitch('no-sandbox'),false,'never disable sandbox');
const server=http.createServer((req,res)=>{
 if(req.url.startsWith('/file')){res.writeHead(200,{'Content-Type':'text/plain','Content-Disposition':'attachment; filename="fixture.txt"'});res.end('synthetic only');return;}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
 res.end('<!doctype html><meta charset="utf-8"><title>Synthetic page</title><body style="font:18px system-ui;margin:60px"><h1>Synthetic local test page</h1><p>No external site or account.</p><a id="download" href="/file" download>Fixture</a></body>');
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,description,timeout=12000){
 const end=Date.now()+timeout;let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await sleep(100);}
 throw Error('Timed out: '+description+(last?': '+last.message:''));
}
let done=false;
function finish(code){
 if(done)return;done=true;clearTimeout(watchdog);server.close();
 // Only the synthetic temporary userData; OS handles may remain until exit.
 app.exit(code);
}
const watchdog=setTimeout(()=>{console.error('Runtime smoke exceeded 120 s');finish(1);},120000);
async function run(){
 const win=await until(()=>BrowserWindow.getAllWindows()[0],'main window');
 const profile=app.getPath('userData');
 assert.ok(path.resolve(profile).startsWith(path.resolve(qaRoot)+path.sep),'synthetic data root only');
 const chrome=win.webContents;
 const ui=(source)=>chrome.executeJavaScript(source,true);
 await until(()=>ui("!!document.querySelector('#tabs .tab.active')"),'initial chrome');
 async function guest(){
  return until(async()=>{
   const id=await ui("document.querySelector('#views webview.active')?.getWebContentsId()");
   const wc=webContents.fromId(id);
   return wc&&!wc.isDestroyed()&&wc.getURL()?wc:null;
  },'active webview');
 }
 async function navigate(url){
  await ui(`{const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}`);
  const wc=await guest();
  await until(()=>!wc.isLoading()&&wc.getURL()===url,'local synthetic navigation');
  return wc;
 }
 async function mode(label,expected){
  await ui("document.querySelector('#mainmenu').click()");
  await ui(`[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()===${JSON.stringify(label)}).click()`);
  await until(()=>ui(`document.querySelector('.tab.active')?.classList.contains(${JSON.stringify(expected)})`),'tab mode '+expected);
  return guest();
 }
 await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',err=>err?reject(err):resolve()));
 const base='http://127.0.0.1:'+server.address().port;
 const fixture=base+'/fixture';
 const normal=await navigate(fixture);
 const prefs=normal.getLastWebPreferences();
 assert.equal(prefs.sandbox,true);assert.equal(prefs.nodeIntegration,false);
 assert.equal(prefs.contextIsolation,true);assert.equal(prefs.webSecurity,true);
 assert.ok(!prefs.preload&&!prefs.preloadURL,'guest must have no preload');
 assert.equal(await normal.executeJavaScript("typeof window.nova==='undefined' && typeof require==='undefined'"),true);
 await normal.executeJavaScript("localStorage.setItem('test-marker','normal');document.cookie='fixture=normal; path=/'");
 assert.equal(await normal.executeJavaScript("localStorage.getItem('test-marker')"),'normal');
 assert.equal(await normal.executeJavaScript("window.open('/popup')===null",true),true);
 assert.equal(await ui("document.querySelector('#siteinfo').title.startsWith('HTTP —')"),true);
 console.log('PASS actual sandboxed guest, popup deny, local HTTP warning');
 // Insecure HTTP/loopback cannot receive an app-level geolocation grant.
 const geo=await normal.executeJavaScript("new Promise(r=>{navigator.geolocation.getCurrentPosition(()=>r('unexpected grant'),e=>r(e.code));setTimeout(()=>r('timeout'),4500)})",true);
 assert.equal(geo,1,'insecure-origin geolocation must be denied');
 let blockedDownload=false;normal.session.once('will-download',(event)=>{blockedDownload=event.defaultPrevented===true;});
 await normal.executeJavaScript("document.querySelector('#download').click()",true);
 await until(()=>blockedDownload,'HTTP download rejected');
 console.log('PASS actual insecure-origin permission and download denial');
 await mode('Инкогнито','incognito');const priv1=await navigate(fixture);
 const privSession=priv1.session; // capture while guest is live
 assert.notEqual(privSession,normal.session);
 assert.equal(await priv1.executeJavaScript("localStorage.getItem('test-marker')"),null);
 assert.equal(await priv1.executeJavaScript("document.cookie.includes('fixture=normal')"),false);
 await priv1.executeJavaScript("localStorage.setItem('test-marker','incognito')");
 await mode('Инкогнито','incognito');const priv2=await navigate(fixture);
 assert.equal(priv2.session,privSession);
 assert.equal(await priv2.executeJavaScript("localStorage.getItem('test-marker')"),'incognito');
 console.log('PASS actual shared incognito session and synthetic storage marker');
 await ui("[...document.querySelectorAll('.tab.incognito .tx')].forEach(b=>b.click())");
 await until(()=>ui("document.querySelectorAll('.tab.incognito').length===0"),'close last private tabs');
 await mode('Инкогнито','incognito');const priv3=await navigate(fixture);
 assert.notEqual(priv3.session,privSession);
 assert.equal(await priv3.executeJavaScript("localStorage.getItem('test-marker')"),null);
 console.log('PASS actual profile storage isolation and fresh private session');
 await mode('Новый профиль Ultra','ultra');const ultra=await navigate(fixture);
 assert.notEqual(ultra.session,normal.session);assert.notEqual(ultra.session,priv3.session);
 assert.equal(await ultra.executeJavaScript("localStorage.getItem('test-marker')"),null);
 await ultra.executeJavaScript("document.cookie='fixture_ultra=synthetic; path=/'");
 const cookies=await ultra.session.cookies.get({name:'fixture_ultra',url:base});
 assert.equal(cookies.length,1);assert.equal(cookies[0].session,true,'session cookies must not be made persistent');
 console.log('PASS actual Ultra isolates profile and preserves session cookie expiry');
 await ui("document.querySelector('#mainmenu').click()");
 await ui("[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()==='Настройки').click()");
 await until(()=>ui("!!document.querySelector('#theme')"),'settings panel');
 await ui("{const s=document.querySelector('#theme');s.value='light';s.dispatchEvent(new Event('change',{bubbles:true}));}");
 assert.equal(await ui("document.documentElement.dataset.theme"),'light');
 if(process.env.TIMUR_QA_SCREENSHOT){
  const shot=await chrome.capturePage();fs.writeFileSync(process.env.TIMUR_QA_SCREENSHOT,shot.toPNG());
 }
 console.log('PASS actual settings/theme, Electron '+process.versions.electron);
 finish(0);
}
require('../main.js');
app.whenReady().then(()=>run()).catch(e=>{console.error('Runtime QA failed:',e.stack||e.message);finish(1);});
