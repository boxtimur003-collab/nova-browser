'use strict';
// Native Electron QA only; synthetic fresh profile and loopback HTTP, no user data.
const {app,BrowserWindow,webContents,ipcMain}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
let stage='GUARD',done=false,watchdog;
function output(line){try{fs.writeSync(1,line+'\n')}catch{console.log(line)}}
function mark(next){stage=next;output('PHASE_A_STAGE_'+next)}
mark('GUARD');
process.on('uncaughtException',()=>finish(1));process.on('unhandledRejection',()=>finish(1));
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.versions.electron,'45.8.2');
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.RUNNER_OS,'Windows');assert.equal(process.env.RUNNER_ARCH,'X64');
assert.equal(process.env.GITHUB_REPOSITORY,'boxtimur003-collab/nova-browser');
assert.equal(process.env.GITHUB_REF,'refs/heads/qa/timurbrowser-visual-vault-native-dec24');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||''));
const parent=path.resolve(process.env.RUNNER_TEMP),parentStat=fs.lstatSync(parent);
assert.ok(parentStat.isDirectory()&&!parentStat.isSymbolicLink());
const qaRoot=fs.mkdtempSync(path.join(parent,'timurbrowser-phase-a-'));
assert.equal(path.dirname(qaRoot).toLowerCase(),parent.toLowerCase());
assert.equal(fs.realpathSync.native(qaRoot).toLowerCase(),path.join(fs.realpathSync.native(parent),path.basename(qaRoot)).toLowerCase());
mark('SYNTHETIC_ROOT');
// Observe the exact handler's result and native events, without changing its
// arguments, ownership/focus checks or result. No query, URL or IDs logged.
let diagBudget=64,findDiag=false,findZeroAccepted=false,findZeroFinal=false;
function diag(code){if(diagBudget-->0)output('PHASE_A_DIAG_'+code);}
function observeIpc(channel,out){
 if(!findDiag)return;
 if(channel==='guest:active')diag(out===true?'IPC_ACTIVE_ACCEPTED':'IPC_ACTIVE_DENIED');
 else if(channel==='guest:find'){if(out===0){findZeroAccepted=true;diag('IPC_FIND_ZERO_ACCEPTED');}else diag(Number.isSafeInteger(out)&&out>0?'IPC_FIND_ACCEPTED':'IPC_FIND_DENIED');}
}
const register=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,handler)=>{
 if(channel!=='guest:active'&&channel!=='guest:find')return register(channel,handler);
 return register(channel,(event,...args)=>{
  try{
   const out=handler(event,...args);
   if(out&&typeof out.then==='function')return out.then(v=>{observeIpc(channel,v);return v;},e=>{if(findDiag)diag(channel==='guest:active'?'IPC_ACTIVE_REJECTED':'IPC_FIND_REJECTED');throw e;});
   observeIpc(channel,out);return out;
  }catch(e){if(findDiag)diag(channel==='guest:active'?'IPC_ACTIVE_REJECTED':'IPC_FIND_REJECTED');throw e;}
 });
};
app.setPath('appData',qaRoot);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
assert.equal(app.commandLine.hasSwitch('no-sandbox'),false);
let offline=true,offlineRequests=0,rapidRequests=0,pageRequested=false,pageResponseFinished=false;
let rapidFirstClosed=false,rapidFirstDestroyed=false,rapidLaterFinished=false,rapidBRequested=false;
let server;server=http.createServer((req,res)=>{
 if(req.url==='/health'){res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('SYNTHETIC_HTTP_READY');return;}
 if(req.url==='/page'){pageRequested=true;res.once('finish',()=>{pageResponseFinished=true;});}
 if(req.url==='/rapid-b')rapidBRequested=true;
 if(req.url==='/rapid-a'){
  const n=++rapidRequests;
  if(n===1)res.once('close',()=>{rapidFirstClosed=true;});
  else res.once('finish',()=>{rapidLaterFinished=true;});
  setTimeout(()=>{if(res.destroyed)return;if(n===1){rapidFirstDestroyed=true;res.destroy();return;}res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<title>Rapid current A</title><p>Current local response</p>');},n===1?600:250);return;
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
 // Verify only the local synthetic fixture, independent from guest navigation.
 let health='';
 const ready=await new Promise((resolve,reject)=>{
  const req=http.get(base+'/health',res=>{res.setEncoding('utf8');res.on('data',x=>{health+=x;if(health.length>64)req.destroy(Error('fixture response bound'));});res.on('end',()=>resolve(res.statusCode===200&&health==='SYNTHETIC_HTTP_READY'));});
  req.on('error',reject);req.setTimeout(3000,()=>req.destroy(Error('fixture health timeout')));
 });
 diag(ready?'FIXTURE_HTTP_READY':'FIXTURE_HTTP_NOT_READY');assert.equal(ready,true);
 const guest=()=>until(async()=>{const id=await ui("document.querySelector('webview.active')?.getWebContentsId()");const wc=webContents.fromId(id);return wc&&!wc.isDestroyed()&&wc.getURL()?wc:null;},'active guest');
 async function go(url){
  await ui(`{const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}`);
 }
 const visible=id=>ui(`!document.querySelector(${JSON.stringify(id)}).hidden`);
 const count=()=>ui("document.querySelector('#find-count').textContent");
 async function snapshot(){
  diag(win.isVisible()?'WINDOW_VISIBLE':'WINDOW_NOT_VISIBLE');
  diag(win.isFocused()?'WINDOW_FOCUSED':'WINDOW_NOT_FOCUSED');
  const id=await ui("document.querySelector('webview.active')?.getWebContentsId()");
  const g=Number.isSafeInteger(id)?webContents.fromId(id):null;
  if(g&&!g.isDestroyed()){diag(g.getType()==='webview'?'GUEST_TYPE_VALID':'GUEST_TYPE_INVALID');diag(g.hostWebContents===win.webContents?'GUEST_HOST_MATCH':'GUEST_HOST_MISMATCH');}else diag('GUEST_UNAVAILABLE');
  const v=await ui("(()=>{const t=cur(),count=document.querySelector('#find-count').textContent;return {ready:t?.ready===true,pending:t?.mainPending===true,failed:t?.failed===true,idValid:Number.isSafeInteger(t?.wcId)&&t.wcId>0,panel:!document.querySelector('#find-panel').hidden,inputFocused:document.activeElement===document.querySelector('#find-input'),status:count==='Поиск…'?'BUSY':count==='Поиск недоступен'?'UNAVAILABLE':count==='Нет совпадений'?'NO_MATCH':count.includes(' из ')?'COUNT':'OTHER'}})()");
  diag(v.ready?'RENDERER_GUEST_READY':'RENDERER_GUEST_NOT_READY');
  diag(v.pending?'RENDERER_PENDING':'RENDERER_NOT_PENDING');
  diag(v.failed?'RENDERER_FAILED':'RENDERER_NOT_FAILED');
  diag(v.idValid?'RENDERER_GUEST_ID_VALID':'RENDERER_GUEST_ID_INVALID');
  diag(v.panel?'FIND_PANEL_VISIBLE':'FIND_PANEL_HIDDEN');
  diag(v.inputFocused?'FIND_INPUT_FOCUSED':'FIND_INPUT_NOT_FOCUSED');
  if(['BUSY','UNAVAILABLE','NO_MATCH','COUNT','OTHER'].includes(v.status))diag('FIND_STATUS_'+v.status);
 }
 async function safeSnapshot(){try{await snapshot();}catch{diag('SNAPSHOT_UNAVAILABLE');}}
 async function checked(fn){
  try{return await fn();}
  catch(e){await safeSnapshot();throw e;}
 }
 const find=async label=>{await ui("document.querySelector('#mainmenu').click();[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()==='Найти на странице').click()");await until(()=>visible('#find-panel'),label);};
 const query=async(q,expected)=>{await ui(`{const f=document.querySelector('#find-input');f.focus();f.value=${JSON.stringify(q)};f.dispatchEvent(new Event('input',{bubbles:true}));}`);await until(async()=>await count()===expected,'native count '+expected);};
 mark('REAL_WINDOW_AND_GUEST');
 // Restricted categorical observation; no raw URL/path/query/error/ID is
 // recorded. This attaches before the existing go() without waiting for a
 // different startup milestone or altering the loadURL result.
 const target=base+'/page';
 const init=await ui(`(()=>{
  const t=cur(),wv=t?.wv;const target=${JSON.stringify(target)};
  if(!wv)return false;const rows=[],listeners=[];let originalLoad=null,wrappedLoad=null;
  const cat=value=>value===target?'TARGET':!value?'NONE':typeof value==='string'&&value.startsWith('file:')?'LOCAL_START':typeof value==='string'&&value.startsWith('http://127.0.0.1:')?'LOOPBACK_OTHER':'OTHER';
  const flag=(value,yes,no)=>value?yes:no;
  const snapshot=()=>{
   const tab=cur();let actual='UNAVAILABLE';try{actual=cat(wv.getURL())}catch{}
   return [flag(tab?.ready,'READY','NOT_READY'),flag(tab?.mainPending,'PENDING','NOT_PENDING'),flag(tab?.failed,'FAILED','NOT_FAILED'),flag(tab?.explicitLoadGeneration===tab?.navGeneration,'EXPLICIT_CURRENT','EXPLICIT_OTHER'),cat(tab?.url),cat(tab?.committedUrl),cat(tab?.attemptedUrl),cat(tab?.expectedStart),actual].join('_');
  };
  const emit=(event,detail='NONE')=>{if(rows.length<40)rows.push(event+'_'+detail+'_'+snapshot());};
  // Existing product handlers run first, so these snapshots reflect real
  // post-handler state at each native event.
  for(const name of ['dom-ready','did-start-navigation','did-redirect-navigation','did-navigate','did-navigate-in-page','did-fail-load','did-start-loading','did-stop-loading']){
   const listen=e=>{const frame=e.isMainFrame===true?'MAIN':e.isMainFrame===false?'SUB':'UNKNOWN';const error=e.errorCode===-3?'ABORTED':Number.isInteger(e.errorCode)&&e.errorCode<0?'NEGATIVE_OTHER':'NO_ERROR';emit(name.toUpperCase().replaceAll('-','_'),frame+'_'+error+'_'+cat(e.validatedURL||e.url));};wv.addEventListener(name,listen);listeners.push([name,listen]);
  }
  try{
   const load=wv.loadURL;originalLoad=load;
   wrappedLoad=function(...args){
    emit('LOAD_CALL',cat(args[0]));
    let result;try{result=load.apply(this,args);}catch(e){emit('LOAD_SYNC_THROW');throw e;}
    Promise.resolve(result).then(()=>{emit('PROMISE_RESOLVE_BEFORE_PRODUCT');queueMicrotask(()=>emit('PROMISE_RESOLVE_AFTER_PRODUCT'));},e=>{emit('PROMISE_REJECT_BEFORE_PRODUCT',e?.code==='ERR_ABORTED'||e?.errno===-3?'ABORTED':'OTHER');queueMicrotask(()=>emit('PROMISE_REJECT_AFTER_PRODUCT'));});
    return result;
   };
   wv.loadURL=wrappedLoad;emit(wv.loadURL===wrappedLoad?'PROMISE_OBSERVER_READY':'PROMISE_OBSERVER_UNAVAILABLE');
  }catch{emit('PROMISE_OBSERVER_UNAVAILABLE');}
  emit('BEFORE_GO');
  window.__qaInitialNav=()=>{const out={rows:[...rows],state:snapshot(),ok:cur()?.ready===true&&!cur()?.mainPending&&!cur()?.failed&&cur()?.committedUrl===target};for(const [name,fn] of listeners)wv.removeEventListener(name,fn);try{if(wrappedLoad&&wv.loadURL===wrappedLoad)wv.loadURL=originalLoad;}catch{}delete window.__qaInitialNav;return out;};
  return true;
 })()`);
 assert.equal(init,true);
 await go(target);const wc=await guest();
 try{await until(()=>!wc.isLoading()&&wc.getURL()===target,'committed page');}
 finally{
  mark('INITIAL_NAV_COMMIT_DIAGNOSTIC');
  diag(pageRequested?'FIXTURE_PAGE_REQUESTED':'FIXTURE_PAGE_NOT_REQUESTED');
  diag(pageResponseFinished?'FIXTURE_PAGE_RESPONSE_FINISHED':'FIXTURE_PAGE_RESPONSE_NOT_FINISHED');
  diag(!wc.isLoading()&&wc.getURL()===target?'NATIVE_FINAL_TARGET':'NATIVE_FINAL_NOT_TARGET');
  const report=await ui('window.__qaInitialNav()');
  // Renderer returns only our synthetic categories, bounded again here.
  const safe=x=>typeof x==='string'&&x.length<=200&&/^[A-Z_]+$/.test(x);
  for(const row of report.rows.slice(0,40))if(safe(row))output('PHASE_A_NAV_DIAG_'+row);
  if(safe(report.state))diag('NAV_FINAL_STATE_'+report.state);
  diag(report.ok===true?'RENDERER_COMMITTED_TARGET':'RENDERER_NOT_COMMITTED_TARGET');
  assert.equal(report.ok,true);
 }
 findDiag=true;
 wc.on('found-in-page',(_event,result)=>{
  if(!findDiag)return;
  if(result?.finalUpdate!==true){diag('NATIVE_RESULT_PARTIAL');return;}
  if(result.requestId===0){findZeroFinal=true;diag('NATIVE_RESULT_ZERO_FINAL');}
  if(!Number.isSafeInteger(result.matches)||result.matches<0){diag('NATIVE_RESULT_INVALID_MATCHES');return;}
  if(result.matches===0){diag('NATIVE_RESULT_FINAL_ZERO');return;}
  diag(Number.isSafeInteger(result.activeMatchOrdinal)&&result.activeMatchOrdinal>=1&&result.activeMatchOrdinal<=result.matches?'NATIVE_RESULT_FINAL_ORDINAL_VALID':'NATIVE_RESULT_FINAL_ORDINAL_INVALID');
 });
 mark('FIND_MENU_VISIBILITY');await checked(()=>find('Find menu'));await safeSnapshot();
 mark('FIND_FIRST_NATIVE_RESULT');await checked(()=>query('SYNTHETIC_FIND_TOKEN','1 из 3'));await safeSnapshot();
 assert.equal(findZeroAccepted,true);assert.equal(findZeroFinal,true);mark('ZERO_NATIVE_REQUEST_CONFIRMED');
 mark('FIND_NEXT_NATIVE_RESULT');await checked(async()=>{await ui("document.querySelector('#find-next').click()");await until(async()=>await count()==='2 из 3','native next')});
 mark('FIND_PREV_NATIVE_RESULT');await checked(async()=>{await ui("document.querySelector('#find-prev').click()");await until(async()=>await count()==='1 из 3','native previous')});
 mark('FIND_NO_MATCH_NATIVE_RESULT');await checked(()=>query('TOKEN_NOT_PRESENT','Нет совпадений'));
 findDiag=false;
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
 mark('ACTUAL_RAPID_A_B_A');
 const rapidA=base+'/rapid-a',rapidB=base+'/rapid-b',rapidPrior=base+'/back-good';
 // Observe exactly the existing rapid attempt sequence without changing its
 // timings, URLs, product handlers, return values, or pass/fail conditions.
 // Only categorical fixed strings cross back to the hosted log.
 const rapidObserver=await ui(`(()=>{
  const t=cur(),wv=t?.wv;const A=${JSON.stringify(rapidA)},B=${JSON.stringify(rapidB)},prior=${JSON.stringify(rapidPrior)};
  if(!wv)return false;const rows=[],listeners=[];let original=null,wrapped=null,lastGen=t.navGeneration;
  const cat=value=>value===A?'A':value===B?'B':value===prior?'PRIOR':!value?'NONE':typeof value==='string'&&value.startsWith('file:')?'LOCAL_START':typeof value==='string'&&value.startsWith('http://127.0.0.1:')?'LOOPBACK_OTHER':'OTHER';
  const flag=(value,yes,no)=>value?yes:no;
  const snapshot=()=>{
   const tab=cur(),generation=tab?.navGeneration;let actual='UNAVAILABLE';try{actual=cat(wv.getURL())}catch{}
   const relation=Number.isSafeInteger(generation)&&Number.isSafeInteger(lastGen)?generation>lastGen?'GEN_ADVANCED':generation===lastGen?'GEN_SAME':'GEN_BACKWARD':'GEN_UNKNOWN';lastGen=generation;
   return [relation,flag(tab===t,'SAME_TAB','OTHER_TAB'),flag(tab?.ready,'READY','NOT_READY'),flag(tab?.mainPending,'PENDING','NOT_PENDING'),flag(tab?.failed,'FAILED','NOT_FAILED'),flag(tab?.explicitLoadGeneration===generation,'EXPLICIT_CURRENT','EXPLICIT_OTHER'),cat(tab?.url),cat(tab?.committedUrl),cat(tab?.attemptedUrl),cat(tab?.expectedStart),cat(tab?.failedUrl),actual].join('_');
  };
  const emit=(event,detail='NONE')=>{if(rows.length<64)rows.push(event+'_'+detail+'_'+snapshot());};
  for(const name of ['dom-ready','did-start-navigation','did-redirect-navigation','did-navigate','did-navigate-in-page','did-fail-load','did-start-loading','did-stop-loading']){
   const listen=e=>{const frame=e.isMainFrame===true?'MAIN':e.isMainFrame===false?'SUB':'UNKNOWN';const error=e.errorCode===-3?'ABORTED':Number.isInteger(e.errorCode)&&e.errorCode<0?'NEGATIVE_OTHER':'NO_ERROR';emit(name.toUpperCase().replaceAll('-','_'),frame+'_'+error+'_'+cat(e.validatedURL||e.url));};
   wv.addEventListener(name,listen);listeners.push([name,listen]);
  }
  try{
   original=wv.loadURL;
   wrapped=function(...args){
    const target=cat(args[0]);emit('LOAD_CALL',target);
    let result;try{result=original.apply(this,args);}catch(e){emit('LOAD_SYNC_THROW',target);throw e;}
    Promise.resolve(result).then(()=>{emit('PROMISE_RESOLVE_BEFORE_PRODUCT',target);queueMicrotask(()=>emit('PROMISE_RESOLVE_AFTER_PRODUCT',target));},e=>{emit('PROMISE_REJECT_BEFORE_PRODUCT',target+'_'+(e?.code==='ERR_ABORTED'||e?.errno===-3?'ABORTED':'OTHER'));queueMicrotask(()=>emit('PROMISE_REJECT_AFTER_PRODUCT',target));});
    return result;
   };
   wv.loadURL=wrapped;emit(wv.loadURL===wrapped?'PROMISE_OBSERVER_READY':'PROMISE_OBSERVER_UNAVAILABLE');
  }catch{emit('PROMISE_OBSERVER_UNAVAILABLE');}
  emit('BEFORE_FIRST_A');
  window.__qaRapidNav=()=>{const out={rows:[...rows],state:snapshot()};for(const [name,fn] of listeners)wv.removeEventListener(name,fn);try{if(wrapped&&wv.loadURL===wrapped)wv.loadURL=original;}catch{}delete window.__qaRapidNav;return out;};
  return true;
 })()`);
 assert.equal(rapidObserver,true);
 try{
  await go(rapidA);await until(()=>rapidRequests>=1,'first delayed A');output('PHASE_A_RAPID_FIRST_A_REQUEST_OBSERVED');
  await go(rapidB);await go(rapidA);output('PHASE_A_RAPID_B_AND_LATEST_A_SENT');
  await until(async()=>rapidRequests>=2&&!(await guest()).isLoading()&&(await guest()).getURL()===rapidA&&!await visible('#load-error'),'latest rapid A');
  await sleep(650);assert.equal(await visible('#load-error'),false);
 }finally{
  const log=(code)=>output('PHASE_A_RAPID_DIAG_'+code);
  log(ready?'FIXTURE_HTTP_READY':'FIXTURE_HTTP_NOT_READY');
  log(rapidRequests>=1?'FIRST_A_REQUESTED':'FIRST_A_NOT_REQUESTED');
  log(rapidRequests>=2?'LATER_A_REQUESTED':'LATER_A_NOT_REQUESTED');
  log(rapidBRequested?'B_REQUESTED':'B_NOT_REQUESTED');
  log(rapidFirstClosed?'FIRST_A_RESPONSE_CLOSED':'FIRST_A_RESPONSE_NOT_CLOSED');
  log(rapidFirstDestroyed?'FIRST_A_RESPONSE_DESTROYED_BY_FIXTURE':'FIRST_A_RESPONSE_NOT_DESTROYED_BY_FIXTURE');
  log(rapidLaterFinished?'LATER_A_RESPONSE_FINISHED':'LATER_A_RESPONSE_NOT_FINISHED');
  try{
   const activeId=await ui("document.querySelector('webview.active')?.getWebContentsId()"),g=Number.isSafeInteger(activeId)?webContents.fromId(activeId):null;
   if(g&&!g.isDestroyed()){log(g.isLoading()?'NATIVE_LOADING':'NATIVE_NOT_LOADING');const final=g.getURL();log(final===rapidA?'NATIVE_FINAL_A':final===rapidB?'NATIVE_FINAL_B':final===rapidPrior?'NATIVE_FINAL_PRIOR':'NATIVE_FINAL_OTHER');}
   else log('NATIVE_GUEST_UNAVAILABLE');
  }catch{log('NATIVE_SNAPSHOT_UNAVAILABLE');}
  try{
   log(await visible('#load-error')?'RENDERER_ERROR_VISIBLE':'RENDERER_ERROR_HIDDEN');
   const report=await ui('window.__qaRapidNav()'),safe=x=>typeof x==='string'&&x.length<=230&&/^[A-Z_]+$/.test(x);
   for(const row of report.rows.slice(0,64))if(safe(row))log('EVENT_'+row);
   if(safe(report.state))log('FINAL_STATE_'+report.state);
  }catch{log('RENDERER_SNAPSHOT_UNAVAILABLE');}
 }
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
