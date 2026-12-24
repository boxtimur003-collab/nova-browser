'use strict';
// Native Electron QA only; synthetic fresh profile and loopback HTTP, no user data.
const {app,BrowserWindow,webContents}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
let stage='GUARD',done=false,watchdog;
function output(line){try{fs.writeSync(1,line+'\n')}catch{console.log(line)}}
function mark(next){stage=next;output('PHASE_A_STAGE_'+next)}
mark('GUARD');
process.on('uncaughtException',()=>finish(1));process.on('unhandledRejection',()=>finish(1));
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.RUNNER_OS,'Windows');assert.equal(process.env.RUNNER_ARCH,'X64');
assert.equal(process.env.GITHUB_REPOSITORY,'boxtimur003-collab/nova-browser');
assert.equal(process.env.GITHUB_REF,'refs/heads/qa/timurbrowser-phase-a-native-dec24');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||''));
const parent=path.resolve(process.env.RUNNER_TEMP),parentStat=fs.lstatSync(parent);
assert.ok(parentStat.isDirectory()&&!parentStat.isSymbolicLink());
const qaRoot=fs.mkdtempSync(path.join(parent,'timurbrowser-phase-a-'));
assert.equal(path.dirname(qaRoot).toLowerCase(),parent.toLowerCase());
assert.equal(fs.realpathSync.native(qaRoot).toLowerCase(),path.join(fs.realpathSync.native(parent),path.basename(qaRoot)).toLowerCase());
mark('SYNTHETIC_ROOT');
app.setPath('appData',qaRoot);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
assert.equal(app.commandLine.hasSwitch('no-sandbox'),false);
let offline=true,offlineRequests=0,rapidRequests=0;
let server;server=http.createServer((req,res)=>{
 if(req.url==='/rapid-a'){
  const n=++rapidRequests;setTimeout(()=>{if(res.destroyed)return;if(n===1){res.destroy();return;}res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<title>Rapid current A</title><p>Current local response</p>');},n===1?600:250);return;
 }
 if(req.url==='/offline'){offlineRequests++;if(offline){res.destroy();return;}}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
 res.end('<!doctype html><meta charset="utf-8"><title>Synthetic fixture</title><p>SYNTHETIC_FIND_TOKEN</p><p>SYNTHETIC_FIND_TOKEN</p><p>SYNTHETIC_FIND_TOKEN</p>');
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=14000){
 const end=Date.now()+timeout;let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await sleep(100);}
 throw Error('Timed out: '+label+(last?': '+last.message:''));
}
watchdog=setTimeout(()=>finish(1),120000);
function finish(code){if(done)return;done=true;clearTimeout(watchdog);try{if(server){server.closeAllConnections();server.close();}}catch{}output(code===0?'PASS_PHASE_A_NATIVE':'FAIL_PHASE_A_STAGE_'+stage);app.exit(code);}
async function run(){
 const win=await until(()=>BrowserWindow.getAllWindows()[0],'main window');win.show();win.focus();
 assert.ok(path.resolve(app.getPath('userData')).startsWith(path.resolve(qaRoot)+path.sep));
 const ui=src=>win.webContents.executeJavaScript(src,true);
 await until(()=>ui("!!document.querySelector('.tab.active')"),'chrome');
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const base='http://127.0.0.1:'+server.address().port;
 const guest=()=>until(async()=>{const id=await ui("document.querySelector('webview.active')?.getWebContentsId()");const wc=webContents.fromId(id);return wc&&!wc.isDestroyed()&&wc.getURL()?wc:null;},'active guest');
 async function go(url){
  await ui(`{const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}`);
 }
 const visible=id=>ui(`!document.querySelector(${JSON.stringify(id)}).hidden`);
 const count=()=>ui("document.querySelector('#find-count').textContent");
 const find=async label=>{await ui("document.querySelector('#mainmenu').click();[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()==='Найти на странице').click()");await until(()=>visible('#find-panel'),label);};
 const query=async(q,expected)=>{await ui(`{const f=document.querySelector('#find-input');f.focus();f.value=${JSON.stringify(q)};f.dispatchEvent(new Event('input',{bubbles:true}));}`);await until(async()=>await count()===expected,'native count '+expected);};
 mark('REAL_WINDOW_AND_GUEST');await go(base+'/page');const wc=await guest();await until(()=>!wc.isLoading()&&wc.getURL()===base+'/page','committed page');
 mark('NATIVE_FIND_MENU');await find('Find menu');
 await query('SYNTHETIC_FIND_TOKEN','1 из 3');
 await ui("document.querySelector('#find-next').click()");await until(async()=>await count()==='2 из 3','native next');
 await ui("document.querySelector('#find-prev').click()");await until(async()=>await count()==='1 из 3','native previous');
 await query('TOKEN_NOT_PRESENT','Нет совпадений');
 await ui("document.querySelector('#find-close').click()");await until(async()=>!await visible('#find-panel'),'close');
 assert.equal(await ui("document.querySelector('#find-input').value"),'');
 assert.equal(await ui("Object.values(localStorage).some(x=>x.includes('TOKEN_NOT_PRESENT')||x.includes('SYNTHETIC_FIND_TOKEN'))"),false);
 mark('GUEST_CTRL_F');wc.focus();wc.sendInputEvent({type:'keyDown',keyCode:'F',modifiers:['control']});wc.sendInputEvent({type:'keyUp',keyCode:'F',modifiers:['control']});
 await until(()=>visible('#find-panel'),'guest Ctrl+F');
 await query('SYNTHETIC_FIND_TOKEN','1 из 3');
 // Native same-guest close/reopen, then a different query. Old find results
 // must not close or repaint the new panel.
 mark('SAME_GUEST_EPOCH');
 await ui("document.querySelector('#find-close').click();document.querySelector('#mainmenu').click();[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()==='Найти на странице').click()");
 await until(()=>visible('#find-panel'),'same guest reopened');
 await query('TOKEN_NOT_PRESENT','Нет совпадений');await sleep(300);
 assert.equal(await visible('#find-panel'),true);assert.equal(await count(),'Нет совпадений');
 mark('TAB_ISOLATION');
 await ui("document.querySelector('#newtab').click()");await until(async()=>!await visible('#find-panel'),'switch clears search');
 await ui("document.querySelector('.tab.normal').click()");await until(async()=>await ui("document.querySelector('#addr').value")===base+'/page','return tab');
 await find('Find after tab switch');assert.equal(await ui("document.querySelector('#find-input').value"),'');
 mark('PERSISTENT_FAILURE_RETRY');await go(base+'/offline');await until(()=>visible('#load-error'),'persistent load error');
 assert.equal(await visible('#find-panel'),false);assert.equal(await ui("document.querySelector('#siteinfo').classList.contains('safe')"),false);
 const before=offlineRequests;await sleep(450);assert.equal(offlineRequests,before);
 offline=false;await ui("document.querySelector('#error-retry').click()");
 await until(async()=>!await visible('#load-error')&&!(await guest()).isLoading()&&(await guest()).getURL()===base+'/offline','explicit Retry success');
 mark('ACTUAL_ERROR_BACK');
 await go(base+'/back-good');await until(async()=>!(await guest()).isLoading()&&(await guest()).getURL()===base+'/back-good','back target committed');
 offline=true;await go(base+'/offline');await until(()=>visible('#load-error'),'second persistent failure');
 assert.equal(await ui("document.querySelector('#error-back').disabled"),false);
 await ui("document.querySelector('#error-back').click()");
 await until(async()=>!await visible('#load-error')&&!(await guest()).isLoading()&&(await guest()).getURL()===base+'/back-good','native Back success');offline=false;
 // Actual rapid A→B→A: first request is held, latest A returns successful.
 // Chromium may cancel old A with ERR_ABORTED rather than emit late failure.
 mark('ACTUAL_RAPID_A_B_A');await go(base+'/rapid-a');await until(()=>rapidRequests>=1,'first delayed A');
 await go(base+'/rapid-b');await go(base+'/rapid-a');
 await until(async()=>rapidRequests>=2&&!(await guest()).isLoading()&&(await guest()).getURL()===base+'/rapid-a'&&!await visible('#load-error'),'latest rapid A');
 await sleep(650);assert.equal(await visible('#load-error'),false);
 // Reopen only an explicitly closed ordinary committed page, not start/private.
 mark('ORDINARY_REOPEN');await ui("document.querySelector('#newtab').click()");
 await until(()=>ui("document.querySelectorAll('.tab.normal').length===3"),'open ordinary tab for reopen');
 await go(base+'/reopen');await until(async()=>!(await guest()).isLoading()&&(await guest()).getURL()===base+'/reopen','reopen fixture committed');
 await ui("document.querySelector('.tab.active .tx').click()");
 await until(()=>ui("document.querySelectorAll('.tab.normal').length===2"),'ordinary closed');
 const current=await guest();current.focus();
 current.sendInputEvent({type:'keyDown',keyCode:'T',modifiers:['control','shift']});current.sendInputEvent({type:'keyUp',keyCode:'T',modifiers:['control','shift']});
 await until(async()=>await ui("document.querySelectorAll('.tab.normal').length===3")&&!(await guest()).isLoading()&&(await guest()).getURL()===base+'/reopen','native reopen accelerator');
 assert.equal(await ui("document.querySelector('.tab.active').classList.contains('normal')"),true);
 mark('PRIVATE_NOT_REOPENED');
 await ui("document.querySelector('#mainmenu').click();[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()==='Инкогнито').click()");
 await until(()=>ui("document.querySelector('.tab.active')?.classList.contains('incognito')"),'private active');
 await go(base+'/private');await until(async()=>!(await guest()).isLoading()&&(await guest()).getURL()===base+'/private','synthetic private committed');
 await ui("document.querySelector('.tab.active .tx').click()");
 await until(()=>ui("!document.querySelector('.tab.incognito')"),'private closed');
 const beforePrivateReopen=await ui("document.querySelectorAll('.tab').length");
 const normal=await guest();normal.focus();normal.sendInputEvent({type:'keyDown',keyCode:'T',modifiers:['control','shift']});normal.sendInputEvent({type:'keyUp',keyCode:'T',modifiers:['control','shift']});
 await sleep(500);
 assert.equal(await ui("document.querySelectorAll('.tab').length"),beforePrivateReopen);
 assert.notEqual((await guest()).getURL(),base+'/private');
 mark('REOPEN_MODAL_AND_RAM_ONLY');
 const tabCount=()=>ui("document.querySelectorAll('.tab.normal').length");
 const normalCount=await tabCount();
 await ui("document.querySelector('#newtab').click()");await until(async()=>await tabCount()===normalCount+1,'modal fixture tab');
 await go(base+'/ram-only-marker');await until(async()=>!(await guest()).isLoading()&&(await guest()).getURL()===base+'/ram-only-marker','RAM marker committed');
 await ui("document.querySelector('.tab.active .tx').click()");await until(async()=>await tabCount()===normalCount,'RAM marker closed');
 assert.equal(await ui("Object.values(localStorage).some(v=>v.includes('/ram-only-marker'))"),false);
 await ui("document.querySelector('#siteinfo').click()");await until(()=>ui("!!document.querySelector('.modal')"),'modal open');
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'T',modifiers:['control','shift']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'T',modifiers:['control','shift']});
 await sleep(350);assert.equal(await tabCount(),normalCount);
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
 await until(()=>ui("!document.querySelector('.modal')"),'modal closed');
 const ordinary=await guest();ordinary.focus();ordinary.sendInputEvent({type:'keyDown',keyCode:'T',modifiers:['control','shift']});ordinary.sendInputEvent({type:'keyUp',keyCode:'T',modifiers:['control','shift']});
 await until(async()=>await tabCount()===normalCount+1&&!(await guest()).isLoading()&&(await guest()).getURL()===base+'/ram-only-marker','modal did not consume RAM entry');
 mark('REOPEN_LAST_TEN_CAP');
 const capBase=await tabCount();
 for(let i=0;i<11;i++){
  await ui("document.querySelector('#newtab').click()");await until(async()=>await tabCount()===capBase+1,'cap prepare');
  const url=base+'/cap-'+i;await go(url);await until(async()=>!(await guest()).isLoading()&&(await guest()).getURL()===url,'cap committed');
  await ui("document.querySelector('.tab.active .tx').click()");await until(async()=>await tabCount()===capBase,'cap closed');
 }
 for(let i=10;i>=1;i--){
  const expected=capBase+11-i;
  const g=await guest();g.focus();g.sendInputEvent({type:'keyDown',keyCode:'T',modifiers:['control','shift']});g.sendInputEvent({type:'keyUp',keyCode:'T',modifiers:['control','shift']});
  await until(async()=>await tabCount()===expected&&!(await guest()).isLoading()&&(await guest()).getURL()===base+'/cap-'+i,'cap LIFO');
 }
 const last=await guest();last.focus();last.sendInputEvent({type:'keyDown',keyCode:'T',modifiers:['control','shift']});last.sendInputEvent({type:'keyUp',keyCode:'T',modifiers:['control','shift']});
 await sleep(450);assert.equal(await tabCount(),capBase+10);assert.notEqual((await guest()).getURL(),base+'/cap-0');
 mark('COMPLETE');
 finish(0);
}
require('../main.js');
app.whenReady().then(()=>run()).catch(()=>finish(1));
