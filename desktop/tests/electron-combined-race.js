'use strict';
// Dedicated disposable Windows QA: exact real application/guest, synthetic
// loopback HTTP only. No account, external site, cert bypass or installed migration.
const {app,BrowserWindow,webContents}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
let stage='GUARD',done=false,watchdog,server;
const log=value=>{try{fs.writeSync(1,value+'\n')}catch{}};
function mark(value){stage=value;log('RACE_QA_STAGE_'+value)}
function finish(code){if(done)return;done=true;clearTimeout(watchdog);try{server?.closeAllConnections();server?.close();}catch{}log(code===0?'RACE_QA_PASS':'RACE_QA_FAIL_'+stage);app.exit(code);}
process.on('uncaughtException',()=>finish(1));process.on('unhandledRejection',()=>finish(1));
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.versions.electron,'45.8.2');
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.RUNNER_OS,'Windows');assert.equal(process.env.RUNNER_ARCH,'X64');
assert.equal(process.env.GITHUB_REPOSITORY,'boxtimur003-collab/nova-browser');
assert.equal(process.env.GITHUB_REF,'refs/heads/qa/timurbrowser-combined-race-stop-dec25');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
assert.match(process.env.GITHUB_SHA||'',/^[a-f0-9]{40}$/);assert.equal(process.env.TIMUR_RACE_SOURCE_SHA,process.env.GITHUB_SHA);
assert.equal(process.env.TIMUR_RACE_GUARD,'reviewed-hosted-native-race-stop-v3');
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||''));
const parent=path.resolve(process.env.RUNNER_TEMP),parentStat=fs.lstatSync(parent);
assert.ok(parentStat.isDirectory()&&!parentStat.isSymbolicLink());
const qaRoot=fs.mkdtempSync(path.join(parent,'timurbrowser-combined-race-'));
assert.equal(path.dirname(qaRoot).toLowerCase(),parent.toLowerCase());
assert.equal(fs.realpathSync.native(qaRoot).toLowerCase(),path.join(fs.realpathSync.native(parent),path.basename(qaRoot)).toLowerCase());
assert.equal(app.isReady(),false);app.setPath('appData',qaRoot);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
for(const forbidden of ['no-sandbox','ignore-certificate-errors','allow-insecure-localhost','disable-web-security'])assert.equal(app.commandLine.hasSwitch(forbidden),false);
mark('SYNTHETIC_ROOT');
let denied=0,offline=true,offlineRequests=0,rapidRequests=0,rapidFirstClosed=false,rapidLaterFinished=false,rapidBRequested=false,cancelRequests=0,cancelFirstClosed=false;
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'none'; img-src 'none'; connect-src 'none'; frame-src 'none'; style-src 'none'"};
server=http.createServer((req,res)=>{
 // Only origin-form requests for the exact local fixture are accepted.
 // Chromium's process-local proxy points here too; all external proxy traffic
 // (absolute-form or CONNECT) is rejected without DNS or forwarding.
 if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+server.address().port||!/^\/[a-z.\-]{1,80}$/.test(req.url||'')){denied++;res.writeHead(403,{'Connection':'close'});res.end();return;}
 if(!['/health','/page','/offline','/back-good','/redirect','/redirect-final','/rapid-a','/rapid-b','/cancel-a'].includes(req.url)){res.writeHead(404,headers);res.end();return;}
 if(req.url==='/health'){res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('SYNTHETIC_HTTP_READY');return;}
 if(req.url==='/offline'){offlineRequests++;if(offline){res.destroy();return;}}
 if(req.url==='/redirect'){res.writeHead(302,{Location:'/redirect-final','Cache-Control':'no-store'});res.end();return;}
 if(req.url==='/cancel-a'){
  const n=++cancelRequests;if(n===1)res.once('close',()=>{cancelFirstClosed=true;});
  setTimeout(()=>{if(res.destroyed)return;if(n===1){res.destroy();return;}res.writeHead(200,headers);res.end('<title>Cancel retry response</title>');},n===1?1500:150);return;
 }
 if(req.url==='/rapid-b')rapidBRequested=true;
 if(req.url==='/rapid-a'){
  const n=++rapidRequests;if(n===1)res.once('close',()=>{rapidFirstClosed=true;});else res.once('finish',()=>{rapidLaterFinished=true;});
  setTimeout(()=>{if(res.destroyed)return;if(n===1){res.destroy();return;}res.writeHead(200,headers);res.end('<title>Rapid current A</title><p>Current local response</p>');},n===1?600:250);return;
 }
 res.writeHead(200,headers);res.end('<!doctype html><meta charset="utf-8"><title>Synthetic fixture</title><p>Synthetic local response</p>');
});
server.on('connect',(_req,socket)=>{denied++;socket.destroy();});
server.requestTimeout=3000;server.headersTimeout=5000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=14000){
 const end=Date.now()+timeout;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch{}await sleep(100);}throw Error('bounded stage timeout');
}
watchdog=setTimeout(()=>finish(1),125000);
async function run(){
 const win=await until(()=>BrowserWindow.getAllWindows()[0]);win.show();win.focus();
 assert.ok(path.resolve(app.getPath('userData')).startsWith(path.resolve(qaRoot)+path.sep));
 assert.equal(win.webContents.getLastWebPreferences().sandbox,true);
 const ui=src=>win.webContents.executeJavaScript(src,true);
 await until(()=>ui("!!document.querySelector('.tab.active')&&verifiedLive(cur())"));
 const base='http://127.0.0.1:'+server.address().port;
 const health=await new Promise((resolve,reject)=>{
  let text='';const req=http.get(base+'/health',res=>{res.setEncoding('utf8');res.on('data',x=>{text+=x;if(text.length>64)req.destroy(Error('response bound'));});res.on('end',()=>resolve(res.statusCode===200&&text==='SYNTHETIC_HTTP_READY'));});req.on('error',reject);req.setTimeout(3000,()=>req.destroy(Error('health timeout')));
 });assert.equal(health,true);
 const guest=async()=>{const id=await ui("cur()?.wv?.getWebContentsId()"),g=Number.isSafeInteger(id)?webContents.fromId(id):null;return g&&!g.isDestroyed()&&g.getType()==='webview'&&g.hostWebContents===win.webContents&&g.getLastWebPreferences().sandbox===true&&g.getLastWebPreferences().nodeIntegration===false?g:null;};
 let owned=await until(guest);
 async function go(url){
  return ui(`{const previous={committed:cur()?.committedUrl,pending:cur()?.mainPending,failed:cur()?.failed};const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));previous}`);
 }
 const chromeState=()=>ui("(()=>{const t=cur(),b=document.querySelector('#siteinfo');return {pending:t?.mainPending===true,failed:t?.failed===true,terminal:!!t?.provenFailure,verified:verifiedLive(t),bookmark:canBookmark(t),safe:b.classList.contains('safe'),insecure:b.classList.contains('insecure'),committed:t?.committedUrl,loading:t?.loading===true}})()");
 async function settled(url){
  const g=await guest();if(g!==owned||g.isLoadingMainFrame()||g.getURL()!==url)return false;
  const c=await chromeState();return !c.pending&&!c.failed&&!c.loading&&c.verified&&c.bookmark&&!c.safe&&c.insecure&&c.committed===url;
 }
 const failVisible=()=>ui("!document.querySelector('#load-error').hidden");
 // Actual owned WebContents event plus post-handler renderer snapshots.
 // Fixed categorical bits only; no raw URL, identifiers, native error text,
 // profile or request data. Observation does NOT change handler/order/timeout.
 async function observedTerminalFailure(target){
  let mainMatching=false,mainOther=false,last='',count=0;
  const onFail=(_event,code,_description,url,isMainFrame)=>{
   if(isMainFrame===true&&code===-324&&url===target)mainMatching=true;
   else if(isMainFrame===true)mainOther=true;
  };
  owned.on('did-fail-load',onFail);
  try{
   await go(target);
   await until(async()=>{
    const result=await ui(`(()=>{
     const t=cur(),a=t?.explicitAttempt,proof=t?.provenFailure,w=t?.wv,U=${JSON.stringify(target)};
     let exactGuest=false,actual='UNKNOWN',idle=false;
     try{exactGuest=!!t&&ownedGuest(t,w,t.wcId);const live=nativeTarget(w.getURL());actual=live===U?'TARGET':live&&live===a?.liveBefore?'BEFORE':live?'OTHER':'NONE';idle=w.isLoadingMainFrame()===false;}catch{}
     return [t?.mainPending?'PENDING':'NOT_PENDING',t?.failed?'FAILED':'NOT_FAILED',proof?.code===-324&&proof?.target===U?'PROOF_MATCH':'NO_PROOF',
      a?.started?'STARTED':'NO_START',a?.failureEvidence?.target===U&&a?.failureEvidence?.code===-324?'FRAME_MATCH':'NO_FRAME_MATCH',
      a?.receipt?.status==='failed'?'REJECTED':a?.receipt?.status==='pending'?'PROMISE_PENDING':'NO_FAILED_RECEIPT',
      a?.rejectionCode===-324&&a?.rejectionTarget===U?'REJECTION_MATCH':'NO_REJECTION_MATCH',
      a?.committedEvidence?'COMMIT_EVIDENCE':'NO_COMMIT_EVIDENCE',a?.overflow?'OVERFLOW':'NO_OVERFLOW',
      a?.prior?.some(r=>r.status!=='aborted'&&r.status!=='terminal-failed')?'PRIOR_BLOCKED':'NO_BLOCKED_PRIOR',
      exactGuest?'OWNED_GUEST':'NO_OWNED_GUEST',idle?'IDLE':'NOT_IDLE',actual].join('_');
    })()`);
    if(typeof result==='string'&&result.length<=400&&/^[A-Z_]+$/.test(result)&&result!==last&&count<10){log('RACE_QA_TERMINAL_DIAG_'+result);last=result;count++;}
    return await failVisible()&&(await chromeState()).terminal;
   });
  }finally{owned.removeListener('did-fail-load',onFail);log(mainMatching?'RACE_QA_NATIVE_FRAME_FAILURE_MATCH':'RACE_QA_NATIVE_FRAME_FAILURE_NOT_MATCH');log(mainOther?'RACE_QA_OTHER_MAIN_FAILURE':'RACE_QA_NO_OTHER_MAIN_FAILURE');}
 }

 const history=()=>ui("nova.history.list('')");
 const noHistory=async url=>assert.equal((await history()).some(entry=>entry.url===url),false);
 mark('REAL_LOCAL_HTTP');await go(base+'/page');await until(()=>settled(base+'/page'));
 mark('REAL_REDIRECT');await go(base+'/redirect');await until(()=>settled(base+'/redirect-final'));await noHistory(base+'/redirect');
 mark('TERMINAL_FAILURE');await observedTerminalFailure(base+'/offline');
 let c=await chromeState();assert.equal(c.safe,false);assert.equal(c.verified,false);assert.equal(c.bookmark,false);await noHistory(base+'/offline');
 const before=offlineRequests;await sleep(450);assert.equal(offlineRequests,before);
 mark('REAL_RETRY');offline=false;await ui("document.querySelector('#error-retry').click()");await until(()=>settled(base+'/offline'));
 mark('BACK_PRIOR');await go(base+'/back-good');await until(()=>settled(base+'/back-good'));
 offline=true;await observedTerminalFailure(base+'/offline');
 const nh=owned.navigationHistory,active=nh.getActiveIndex();
 if(!nh.canGoBack()||nh.getEntryAtIndex(active)?.url!==base+'/offline'||nh.getEntryAtIndex(active-1)?.url!==base+'/back-good'){
  mark('BACK_UNSUPPORTED_NATIVE_HISTORY');throw Error('native history cannot prove exact back destination');
 }
 mark('BACK_OWNERSHIP_NEGATIVES');
 assert.equal(await ui(`nova.recoverBack(0,${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/back-good')})`),false);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/page')})`),false);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/page')},${JSON.stringify(base+'/back-good')})`),false);
 win.hide();assert.equal(win.isVisible(),false);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/back-good')})`),false);
 win.show();win.focus();await until(()=>win.isVisible()&&win.isFocused());
 await ui("document.querySelector('#newtab').click()");await until(async()=>{const g=await guest();return g&&g!==owned;});
 assert.equal(await ui("syncFindGuest()"),true);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/back-good')})`),false);
 await ui("document.querySelector('.tab.active .tx').click()");await until(async()=>await guest()===owned);
 assert.equal(await ui("syncFindGuest()"),true);
 assert.equal(await failVisible(),true);assert.equal((await chromeState()).terminal,true);assert.equal(owned.getURL(),base+'/offline');
 mark('REAL_ERROR_BACK');assert.equal(await ui("document.querySelector('#error-back').disabled"),false);
 await ui("document.querySelector('#error-back').click()");await until(()=>settled(base+'/back-good'));offline=false;
 mark('CANCEL_PENDING_SAME_TARGET');
 const cancelled=base+'/cancel-a';await go(cancelled);await until(()=>cancelRequests>=1);
 const pending=await chromeState();assert(pending.pending&&!pending.verified&&!pending.bookmark&&!pending.safe);
 const beforeCancel=await ui("cur().navGeneration");await ui("cmd('back');cmd('forward');cmd('reload')");
 assert.equal(await ui("cur().navGeneration"),beforeCancel);
 await ui("document.querySelector('#reload').click()");await until(()=>failVisible());
 assert.equal((await chromeState()).safe,false);assert.equal((await chromeState()).bookmark,false);await noHistory(cancelled);
 await until(()=>cancelFirstClosed);
 // Pinned Electron actual prior run proved stop settles generic ERR_FAILED
 // (-2), not abort. Do NOT equate the two or release the old receipt.
 mark('CANCEL_RECEIPT_GENERIC_FAILURE');
 await until(()=>ui(`cur()?.retiredExplicit?.some(r=>r.status==='failed'&&r.rejectionCode===-2&&r.rejectionTarget===${JSON.stringify(cancelled)}&&r.targets.includes(${JSON.stringify(cancelled)}))===true`));
 const oldOwned=owned,oldTab=await ui("(()=>{const t=cur();return {id:t.id,mode:t.mode,partition:t.partition,env:t.env?.id||null}})()");
 const oldQuarantined=()=>ui(`(()=>{
  const t=S.tabs.find(t=>t.id===${oldTab.id});return !!t&&t.failed===true&&!TimurNavigation.rawAllowed(t)&&!canBookmark(t)&&t.committedUrl!==${JSON.stringify(cancelled)}&&t.retiredExplicit.some(r=>r.status==='failed'&&r.rejectionCode===-2&&r.rejectionTarget===${JSON.stringify(cancelled)})&&t.wcId===${oldOwned.id};
 })()`);
 assert.equal(await oldQuarantined(),true);assert.equal((await chromeState()).safe,false);assert.equal((await chromeState()).bookmark,false);await noHistory(cancelled);
 assert.equal(await ui("document.querySelector('#error-retry').textContent"),'Повторить в новой вкладке');
 const beforeTabs=await ui("S.tabs.length");await ui("cmd('reload')");assert.equal(await ui("S.tabs.length"),beforeTabs);
 mark('CANCEL_EXPLICIT_FRESH_RETRY');
 await ui("document.querySelector('#error-retry').focus();document.querySelector('#error-retry').click()");
 owned=await until(async()=>{const g=await guest();return g&&g!==oldOwned?g:null;});
 await until(()=>settled(cancelled));assert.equal(oldOwned.isDestroyed(),false);assert.equal(oldOwned.hostWebContents,win.webContents);
 const fresh=await ui("(()=>{const t=cur();return {id:t.id,mode:t.mode,partition:t.partition,env:t.env?.id||null}})()");
 assert.notEqual(fresh.id,oldTab.id);assert.equal(fresh.mode,oldTab.mode);assert.equal(fresh.partition,oldTab.partition);assert.equal(fresh.env,oldTab.env);assert.equal(await oldQuarantined(),true);
 assert.equal((await history()).some(entry=>entry.url===cancelled),true);
 mark('RAPID_PRIOR');await go(base+'/back-good');await until(()=>settled(base+'/back-good'));
 const A=base+'/rapid-a',B=base+'/rapid-b',prior=base+'/back-good';
 // Categorical native event observation only; no intercepted loadURL,
 // no synthetic event dispatch, no altered native Promise or renderer state.
 const rows=[];const cat=value=>value===A?'A':value===B?'B':value===prior?'PRIOR':'OTHER';
 const observe=(event,url,isInPlace,isMainFrame)=>{if(rows.length<40)rows.push(cat(url)+'_'+(isMainFrame===false?'SUB':'MAIN'));};
 owned.on('did-start-navigation',observe);owned.on('did-navigate',observe);
 mark('REAL_RAPID_A_B_A');
 try{
  await go(A);await until(()=>rapidRequests>=1);
  c=await chromeState();assert.equal(c.verified,false);assert.equal(c.bookmark,false);assert.equal(c.safe,false);
  await go(B);const previous=await go(A);
  await until(async()=>rapidRequests>=2&&rapidLaterFinished&&await settled(A));
  await sleep(4400);assert.equal(await settled(A),true);
  if(previous?.committed!==B||previous.pending||previous.failed)await noHistory(B);
  assert.equal((await history()).some(entry=>entry.url===A),true);
 }finally{
  owned.removeListener('did-start-navigation',observe);owned.removeListener('did-navigate',observe);
  for(const row of rows)log('RACE_QA_EVENT_'+row);
  log(rapidFirstClosed?'RACE_QA_FIRST_A_CLOSED':'RACE_QA_FIRST_A_NOT_CLOSED');
  log(rapidBRequested?'RACE_QA_B_REQUESTED':'RACE_QA_B_NOT_REQUESTED');
  log(rapidLaterFinished?'RACE_QA_LATER_A_FINISHED':'RACE_QA_LATER_A_NOT_FINISHED');
  const g=await guest();log(g===owned&&!g.isLoadingMainFrame()&&g.getURL()===A?'RACE_QA_NATIVE_FINAL_A':'RACE_QA_NATIVE_NOT_FINAL_A');
  const final=await chromeState();log(final.committed===A&&!final.pending&&!final.failed&&final.verified?'RACE_QA_RENDERER_FINAL_A':'RACE_QA_RENDERER_NOT_FINAL_A');
 }
 assert.equal(await oldQuarantined(),true);
 mark('LOCAL_NETWORK_BOUNDARY');assert.equal(denied,0);finish(0);
}
server.once('error',()=>finish(1));
server.listen(0,'127.0.0.1',()=>{
 try{
  // Fail closed rather than launching after the proxy switch would be late.
  assert.equal(app.isReady(),false);
  app.commandLine.appendSwitch('proxy-server','http://127.0.0.1:'+server.address().port);
  app.commandLine.appendSwitch('proxy-bypass-list','127.0.0.1');
  mark('LOCAL_PROXY_GUARD_READY');require('../main.js');
  app.whenReady().then(run).catch(()=>finish(1));
 }catch{finish(1);}
});
