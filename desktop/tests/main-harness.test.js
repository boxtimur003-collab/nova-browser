'use strict';
// Execute actual main.js with a synthetic Electron facade. No network, disk
// profile, real device permission, or secret is used. This is not a GUI test.
const {EventEmitter}=require('node:events');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const vm=require('node:vm');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
function harness(fixture,config={}){
 let wcSeq=0;
 const app=new EventEmitter(),handlers=new Map(),parts=new Map(),guests=[],windows=[];
 const chromeFile=path.resolve(__dirname,'../renderer/index.html');
 const startFile=pathToFileURL(path.resolve(__dirname,'../renderer/start.html')).href;
 const appPath='/synthetic-only',startup={paths:[],locks:0,ready:0,errors:[],exits:[],checks:0,quits:0,shows:0};
 Object.assign(app,{requestSingleInstanceLock:()=>{startup.locks++;return !config.secondInstance;},setAppUserModelId(){},setName(){},setPath(k,v){startup.paths.push([k,v]);},whenReady:()=>({then(fn){startup.ready++;fn();}}),getVersion:()=> 'qa',getPath:()=>appPath,quit(){startup.quits++;},exit(code){startup.exits.push(code);}});
 class WC extends EventEmitter{
  constructor(s=null,type='webview'){super();this.id=++wcSeq;this.finds=[];this.stops=[];this.sent=[];this.zoomMode='default';this.zoomFactor=1;this.zoomChanges=[];this.loadingMain=false;this.session=s;this.type=type;this.url='https://a.test/p';this.mainFrame={url:this.url};this.focus=true;this.destroyed=false;}
  setWindowOpenHandler(h){this.popup=h;} setWebRTCIPHandlingPolicy(v){this.webrtc=v;} getType(){return this.type;} getURL(){return this.url;}getTitle(){return this.title||'Synthetic page';}
  isDestroyed(){return this.destroyed;} isFocused(){return this.focus;} close(){this.destroyed=true;}
  send(...args){this.sent.push(args);}
  findInPage(query,opts){const id=Object.hasOwn(this,'overrideFindId')?this.overrideFindId:this.finds.length;this.finds.push({query,opts,id});return id;}
  stopFindInPage(action){this.stops.push(action);}
  getZoomMode(){return this.zoomMode;}getZoomFactor(){return this.zoomFactor;}isLoadingMainFrame(){return this.loadingMain;}
  setZoomFactor(factor){this.zoomChanges.push(factor);if(!this.rejectZoom)this.zoomFactor=factor;}
 }
 class BW extends EventEmitter{
  constructor(options){super();if(config.windowConstructorError)throw Error('synthetic window constructor error');this.options=options;this.webContents=new WC(null,'window');this.focus=true;this.visible=!config.initialHidden;this.destroyed=false;windows.push(this);}
  setTitleBarOverlay(value){this.overlay=value;}
  setMenuBarVisibility(){}
  loadFile(f){
    if(config.loadFileThrows)throw Error('synthetic local renderer error');
    this.webContents.url=pathToFileURL(f).href;this.webContents.mainFrame.url=this.webContents.url;
    if(config.loadPending){
      const p=new Promise((resolve,reject)=>{startup.resolveLoad=resolve;startup.rejectLoad=reject;});
      // Prevent the baseline's genuinely unhandled rejection from terminating
      // the test process. The Promise itself is still rejected, and we assert
      // what the actual app's independent handling did (or did not do).
      p.catch(()=>{});return p;
    }
    return Promise.resolve();
  }
  show(){startup.shows++;this.visible=true;}
  isDestroyed(){return this.destroyed;}isFocused(){return this.focus;}isVisible(){return this.visible;}
  static getAllWindows(){return windows.filter(w=>!w.destroyed);}
 }
 class Session extends EventEmitter{
  constructor(){super();this.webRequest={onBeforeRequest:h=>this.before=h,onHeadersReceived:h=>this.recv=h,onBeforeSendHeaders:h=>this.sendHeaders=h};}
  setPermissionCheckHandler(h){this.check=h;}setPermissionRequestHandler(h){this.request=h;}
  setDevicePermissionHandler(h){this.device=h;}setDisplayMediaRequestHandler(h){this.capture=h;}
  async clearStorageData(){} async clearCache(){} async clearHostResolverCache(){} async clearAuthCache(){}
 }
 const native={answer:1,save:null,prompts:[],downloads:[],encryption:false,failWrite:false,failExpected:false,failEncrypt:false,failDecrypt:false,ciphers:new Map(),encryptCount:0,failBookmarkWrite:false,bookmarkWrites:[],now:Date.now()};
 const electron={app,BrowserWindow:BW,ipcMain:{handle:(c,h)=>handlers.set(c,h)},session:{fromPartition:p=>{if(!parts.has(p))parts.set(p,new Session());return parts.get(p);}},
  safeStorage:{isEncryptionAvailable:()=>native.encryption,getSelectedStorageBackend:()=> 'basic_text',encryptString:value=>{if(native.failEncrypt)throw Error('synthetic encryption failure');const token='opaque-test-cipher-'+(++native.encryptCount);native.ciphers.set(token,value);return Buffer.from(token);},decryptString:buffer=>{if(native.failDecrypt)throw Error('synthetic decryption failure');return native.ciphers.get(buffer.toString())??'synthetic-only';}},dialog:{showErrorBox:(title,message)=>startup.errors.push({title,message}),showMessageBox:async(_w,d)=>{native.prompts.push(d.message);if(native.gate)await native.gate;return {response:native.answer};},showSaveDialogSync:(_w,o)=>{native.downloads.push(o);return native.save;}},
  Menu:{setApplicationMenu(){},buildFromTemplate:()=>({popup(){}})},clipboard:{},webContents:{getAllWebContents:()=>guests,fromId:id=>guests.find(x=>x.id===id)}};
 const writes=[];const fakeFs={existsSync(){return false;},mkdirSync(){}};
 class FakeStore{read(){return fixture===undefined?undefined:JSON.parse(fixture);}checkExpected(){if(native.failExpected)throw Error('fixture changed');}write(v){if(native.failWrite)throw Error('fixture write failed');writes.push(JSON.stringify(v));}}
 const realBookmarks=require('../bookmarks');
 const bookmarkStore={read:()=>config.bookmarks===undefined?undefined:JSON.parse(config.bookmarks),write:value=>{if(native.failBookmarkWrite)throw Error('fixture bookmark write failed');native.bookmarkWrites.push(JSON.stringify(value));}};
 const req=id=>id==='./bookmarks'?{...realBookmarks,BookmarkRepository:{forProfile:()=>new realBookmarks.BookmarkRepository(bookmarkStore)}}:id==='electron'?electron:id==='fs'?fakeFs:id==='./state-store'?{ProfileStore:FakeStore,selectLegacyRoot:()=>{if(config.badRoot)throw Error('fixture redirect');return {root:appPath,rootId:{}};},verifyLegacyRoot:()=>{startup.checks++;if(config.failCheck===startup.checks)throw Error('fixture changed');return true;}}:id==='./security'?require('../security'):id==='./renderer/themes'?require('../renderer/themes'):id==='./renderer/vault-fields'?require('../renderer/vault-fields'):require(id);
 vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../main.js'),'utf8'),{require:req,__dirname:path.resolve(__dirname,'..'),console,Buffer,URL,Date:config.clock?class extends Date{static now(){return native.now;}}:Date,setTimeout,clearTimeout,process:{platform:'win32'}},{filename:'main.js'});
 if(!windows.length)return {app,handlers,windows,startup,writes};
 const chrome=windows[0].webContents,evt={sender:chrome,senderFrame:chrome.mainFrame};
 function call(name,...args){return handlers.get(name)(evt,...args);}
 function attach(partition,src=startFile){
  const ev={blocked:false,preventDefault(){this.blocked=true;}},wp={preload:'bad',preloadURL:'bad',nodeIntegration:true,webSecurity:false,allowRunningInsecureContent:true},params={partition,src,allowpopups:true};
  chrome.emit('will-attach-webview',ev,wp,params);
  if(ev.blocked)return {ev,wp,params};
  const wc=new WC(parts.get(partition));wc.zoomMode=wp.zoomMode;wc.zoomFactor=wp.zoomFactor;wc.hostWebContents=chrome;guests.push(wc);app.emit('web-contents-created',{},wc);chrome.emit('did-attach-webview',{},wc);
  return {ev,wp,params,wc,s:parts.get(partition)};
 }
 return {app,handlers,parts,guests,chrome,call,attach,native,win:windows[0],chromeFile,startFile,writes,startup};
}
const denyEvent=()=>({blocked:false,preventDefault(){this.blocked=true;}});
test('real main handlers reject untrusted sender, wrong mode/partition and arbitrary guest preload',()=>{
 const h=harness();
 assert.throws(()=>h.handlers.get('app:info')({sender:{},senderFrame:h.chrome.mainFrame}),/Непроверенный/);
 assert.throws(()=>h.handlers.get('vault:list')({sender:h.chrome,senderFrame:{url:h.chrome.mainFrame.url}}),/Непроверенный/);
 assert.throws(()=>h.call('session:prepare','persist:nova-main','incognito'),/Непроверенная/);
 assert.throws(()=>h.call('session:prepare','persist:ultra-123456abcdef','ultra'),/Непроверенная/);
 assert.equal(h.attach('persist:nova-main').ev.blocked,true);
 assert.equal(h.call('session:prepare','persist:nova-main','normal'),true);
 assert.equal(h.attach('persist:nova-main','file:///C:/Users/data').ev.blocked,true);
 const x=h.attach('persist:nova-main');
 assert.equal(x.ev.blocked,false);assert.equal(x.wp.preload,undefined);assert.equal(x.wp.preloadURL,undefined);
 assert.equal(x.wp.nodeIntegration,false);assert.equal(x.wp.sandbox,true);assert.equal(x.wp.webSecurity,true);assert.equal(x.params.allowpopups,undefined);
 assert.equal(x.wc.popup({url:'https://example.test/'}).action,'deny');
 const ev=denyEvent();x.wc.emit('will-redirect',ev,'file:///C:/secret');assert.equal(ev.blocked,true);
 const cert=denyEvent();let accepted;h.app.emit('certificate-error',cert,x.wc,'https://bad.test','CERT',{},v=>accepted=v);assert.equal(cert.blocked,true);assert.equal(accepted,false);
});
test('actual permission callbacks separate camera/mic and revoke on main navigation; no device/screen consent',async()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');const {wc,s}=h.attach('persist:nova-main');
 const details={isMainFrame:true,requestingUrl:'https://a.test/p',mediaTypes:['audio'],mediaType:'audio'};
 let result;h.native.answer=0;
 await s.request(wc,'media',v=>result=v,details);assert.equal(result,true);assert.match(h.native.prompts[0],/микрофон/);
 assert.equal(s.check(wc,'media','https://a.test',details),true);
 wc.focus=false;assert.equal(s.check(wc,'media','https://a.test',details),false);wc.focus=true;
 assert.equal(s.check(wc,'media','https://a.test',{...details,mediaType:'video'}),false);
 await s.request(wc,'media',v=>result=v,{...details,isMainFrame:false});assert.equal(result,false);
 wc.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false});
 assert.equal(s.check(wc,'media','https://a.test',details),false);
 await s.request(wc,'openExternal',v=>result=v,details);assert.equal(result,false);
 let release;h.native.gate=new Promise(r=>release=r);const pending=s.request(wc,'media',v=>result=v,details);wc.focus=false;release();await pending;assert.equal(result,false);wc.focus=true;
 assert.equal(s.device({}),false);s.capture({},streams=>assert.equal(Object.keys(streams).length,0));
});
test('actual download handlers deny private, non-HTTPS and cancelled save; explicit normal path only',()=>{
 const h=harness();h.call('session:prepare','nova-incog-123456abcdef','incognito');h.call('session:prepare','persist:nova-main','normal');
 const privateGuest=h.attach('nova-incog-123456abcdef'),normal=h.attach('persist:nova-main');
 class Item extends EventEmitter{getURL(){return this.url||'https://a.test/file';}getFilename(){return '../../demo.txt';}setSavePath(p){this.path=p;}getReceivedBytes(){return 0;}getTotalBytes(){return 42;}}
 let e=denyEvent(),it=new Item();privateGuest.s.emit('will-download',e,it,privateGuest.wc);assert.equal(e.blocked,true);assert.equal(h.native.downloads.length,0);
 e=denyEvent();it=new Item();it.url='http://a.test/file';normal.s.emit('will-download',e,it,normal.wc);assert.equal(e.blocked,true);
 e=denyEvent();it=new Item();normal.s.emit('will-download',e,it,normal.wc);assert.equal(e.blocked,true);assert.equal(it.path,undefined);
 e=denyEvent();it=new Item();h.native.save='/explicit/qa.txt';normal.s.emit('will-download',e,it,normal.wc);assert.equal(e.blocked,false);assert.equal(it.path,'/explicit/qa.txt');
});

test('corrupt local database is read-only and never overwritten by ordinary navigation',()=>{
 for(const data of ['{broken','null',JSON.stringify({history:[],envs:[],vault:{items:{malformed:true}}})]){
  const h=harness(data);assert.equal(h.call('app:info').storageReadOnly,true);
  assert.equal(h.call('history:add','https://fixture.test','Synthetic'),false);
  assert.throws(()=>h.call('env:create'),/только для чтения/);
  assert.equal(h.writes.length,0);
 }
 const clean=harness(JSON.stringify({history:[],envs:[],vault:{items:[{id:'a',pw:'ciphertext',fp:'obsolete'}]}}));
 assert.equal(clean.call('app:info').storageReadOnly,false);assert.equal(clean.writes.length,1);
 assert.equal(JSON.parse(clean.writes[0]).vault.items[0].pw,'ciphertext');assert.equal(Object.hasOwn(JSON.parse(clean.writes[0]).vault.items[0],'fp'),false);
});

test('retiring private session rejects concurrent prepare and attach, then clears once',async()=>{
 const h=harness(),p='nova-incog-123456abcdef';h.call('session:prepare',p,'incognito');const {wc,s}=h.attach(p);
 let release;let runs=0;s.clearStorageData=async()=>{runs++;await new Promise(r=>release=r);};wc.close();
 const clear=h.call('incog:reset',p);await new Promise(r=>setImmediate(r));
 assert.throws(()=>h.call('session:prepare',p,'incognito'),/Непроверенная/);
 assert.equal(h.attach(p).ev.blocked,true);
 assert.equal(await h.call('incog:reset',p),false);
 release();assert.equal(await clear,true);assert.equal(runs,1);assert.equal(h.attach(p).ev.blocked,true);
});
test('retiring Ultra environment rejects concurrent attachment during async cleanup',async()=>{
 const h=harness(),env=h.call('env:create'),p='persist:ultra-'+env.id;h.call('session:prepare',p,'ultra');const {wc,s}=h.attach(p);
 let release;s.clearStorageData=async()=>{await new Promise(r=>release=r);};wc.close();
 const clear=h.call('env:remove',env.id);await new Promise(r=>setImmediate(r));
 assert.throws(()=>h.call('session:prepare',p,'ultra'),/Непроверенная/);
 assert.equal(h.attach(p).ev.blocked,true);
 release();assert.equal(await clear,true);assert.equal(h.attach(p).ev.blocked,true);
});

test('a guest attach already in flight cannot cross retiring boundary',async()=>{
 const h=harness(),p='nova-incog-aaaabbbbcccc';h.call('session:prepare',p,'incognito');const ev=denyEvent(),wp={},params={partition:p,src:h.startFile};
 h.chrome.emit('will-attach-webview',ev,wp,params);assert.equal(ev.blocked,false);
 const clear=h.call('incog:reset',p);await new Promise(r=>setImmediate(r));assert.equal(h.attach(p).ev.blocked,true);
 const ses=h.parts.get(p),wc={session:ses,destroyed:false,close(){this.destroyed=true;}};
 h.chrome.emit('did-attach-webview',{},wc);assert.equal(wc.destroyed,true);
 assert.equal(await clear,true);
});


test('failed metadata save does not report success or mutate in-memory history',()=>{
 const h=harness();assert.equal(h.call('history:add','https://fixture.test','Synthetic'),true);
 h.native.failWrite=true;
 assert.equal(h.call('history:clear'),false);
 assert.equal(h.call('history:list','').length,1);
 assert.equal(h.call('app:info').storageReadOnly,true);
 assert.equal(h.call('history:add','https://other.test','Other'),false);
 assert.equal(h.writes.length,1);
});
test('failed profile rename is transactional and conflict blocks destructive clear before it starts',async()=>{
 const h=harness(),env=h.call('env:create');
 h.native.failWrite=true;
 assert.equal(h.call('env:rename',env.id,'New name'),false);
 assert.equal(h.call('env:list')[0].name,env.name);
 const other=harness(),e=other.call('env:create'),p='persist:ultra-'+e.id;
 other.call('session:prepare',p,'ultra');const s=other.parts.get(p);let cleared=0;s.clearStorageData=async()=>{cleared++;};
 other.native.failExpected=true;
 assert.equal(await other.call('env:remove',e.id),false);assert.equal(cleared,0);assert.equal(other.call('env:list').length,1);
 const partial=harness(),pEnv=partial.call('env:create'),pPart='persist:ultra-'+pEnv.id;partial.call('session:prepare',pPart,'ultra');let didClear=0;partial.parts.get(pPart).clearStorageData=async()=>{didClear++;};partial.native.failWrite=true;
 const result=await partial.call('env:remove',pEnv.id);assert.equal(result.cleared,true);assert.equal(result.saved,false);assert.equal(didClear,1);assert.equal(partial.call('env:list').length,1);assert.equal(partial.call('app:info').storageReadOnly,true);
});
test('vault requires successful PIN write and main-window focus; blur/minimize reset unlock',()=>{
 const first=harness();first.native.encryption=true;first.native.failWrite=true;
 assert.equal(first.call('vault:setPin','synthetic-pin'),false);assert.equal(first.call('vault:status').hasPin,false);
 const h=harness();h.native.encryption=true;
 assert.equal(h.call('vault:setPin','synthetic-pin'),true);assert.equal(h.call('vault:status').unlocked,true);
 h.win.focus=false;h.win.emit('blur');assert.equal(h.call('vault:status').unlocked,false);
 assert.equal(h.call('vault:unlock','synthetic-pin'),false);
 h.win.focus=true;assert.equal(h.call('vault:unlock','synthetic-pin'),true);
 h.win.emit('minimize');assert.equal(h.call('vault:status').unlocked,false);
});


test('redirected legacy root blocks setPath, lock, runtime handlers and window; no fallback profile',()=>{
 const h=harness(undefined,{badRoot:true});assert.equal(h.startup.paths.length,0);assert.equal(h.startup.locks,0);assert.equal(h.windows.length,0);assert.equal(h.handlers.size,0);assert.deepEqual(h.startup.exits,[1]);assert.equal(h.startup.errors.length,1);
 assert.doesNotMatch(h.startup.errors[0].message,/synthetic-only|fixture redirect/);
});
test('changed root before single-instance lock or ready and second instance never create window',()=>{
 const beforeLock=harness(undefined,{failCheck:2});assert.equal(beforeLock.startup.paths.length,1);assert.equal(beforeLock.startup.locks,0);assert.equal(beforeLock.windows.length,0);assert.deepEqual(beforeLock.startup.exits,[1]);
 for(const c of [{failCheck:3},{failCheck:4}]){const h=harness(undefined,c);assert.equal(h.windows.length,0);assert.deepEqual(h.startup.exits,[1]);}
 const second=harness(undefined,{secondInstance:true});assert.equal(second.startup.locks,1);assert.equal(second.windows.length,0);assert.equal(second.handlers.size,0);assert.deepEqual(second.startup.exits,[0]);assert.equal(second.startup.errors.length,0);
});

test('find IPC scopes active owned guest, native options, final IDs and lifecycle',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');h.call('session:prepare','nova-incog-123456abcdef','incognito');
 const a=h.attach('persist:nova-main').wc,b=h.attach('nova-incog-123456abcdef').wc;
 assert.throws(()=>h.handlers.get('guest:find')({sender:a,senderFrame:a.mainFrame},a.id,'token','initial',1),/Непроверенный/);
 assert.equal(h.call('guest:find',a.id,'token','initial',1,1),null);
 assert.equal(h.call('guest:active',a.id,true,1),true);
 assert.equal(h.call('guest:active',b.id,'invalid',1),false);
 assert.equal(h.call('guest:find',b.id,'token','initial',1,1),null);
 a.hostWebContents=b;assert.equal(h.call('guest:find',a.id,'token','initial',1,1),null);a.hostWebContents=h.chrome;
 for(const query of ['', 'x'.repeat(257),'t\x00'])assert.equal(h.call('guest:find',a.id,query,'initial',1,1),null);
 h.win.visible=false;assert.equal(h.call('guest:find',a.id,'token','initial',1,1),null);h.win.visible=true;
 h.win.focus=false;assert.equal(h.call('guest:find',a.id,'token','initial',1,1),null);h.win.focus=true;
 assert.equal(h.call('guest:find',a.id,'token','initial',1,1),0);
 assert.equal(a.finds[0].opts.findNext,true);assert.equal(a.finds[0].opts.forward,true);
 assert.equal(h.call('guest:find',a.id,'token','next',2,1),null);
 a.emit('found-in-page',{}, {requestId:0,matches:3,activeMatchOrdinal:1,finalUpdate:false});
 a.emit('found-in-page',{}, {requestId:1,matches:3,activeMatchOrdinal:1,finalUpdate:true});
 b.emit('found-in-page',{}, {requestId:0,matches:3,activeMatchOrdinal:1,finalUpdate:true});
 assert.equal(h.chrome.sent.length,0);
 a.emit('found-in-page',{}, {requestId:0,matches:3,activeMatchOrdinal:1,finalUpdate:true});
 assert.equal(h.chrome.sent[0][0],'find:result');assert.equal(h.chrome.sent[0][1].generation,1);assert.equal(h.chrome.sent[0][1].requestId,0);
 assert.equal(h.call('guest:find',a.id,'wrong','next',2,1),null);
 assert.equal(h.call('guest:find',a.id,'token','prev',2,1),1);
 assert.equal(a.finds[1].opts.findNext,false);assert.equal(a.finds[1].opts.forward,false);
 a.emit('found-in-page',{}, {requestId:0,matches:99,activeMatchOrdinal:99,finalUpdate:true});assert.equal(h.chrome.sent.length,1);
 a.emit('found-in-page',{}, {requestId:1,matches:3,activeMatchOrdinal:3,finalUpdate:true});
 assert.equal(h.chrome.sent.at(-1)[1].index,3);
 assert.equal(h.call('guest:active',b.id,true,1),true);assert.deepEqual(a.stops,['clearSelection']);
 a.emit('found-in-page',{}, {requestId:1,matches:3,activeMatchOrdinal:1,finalUpdate:true});
 assert.equal(h.chrome.sent.length,2);
 assert.equal(h.call('guest:find',b.id,'private-token','initial',3,1),0);
 b.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false});
 assert.deepEqual(b.stops,['clearSelection']);assert.equal(h.chrome.sent.at(-1)[0],'find:closed');assert.equal(h.chrome.sent.at(-1)[1].wcId,b.id);assert.equal(h.chrome.sent.at(-1)[1].epoch,1);
 assert.equal(h.call('guest:find',b.id,'private-token','initial',4,1),null);
 assert.equal(h.call('guest:active',b.id,true,2),true);assert.equal(h.call('guest:find',b.id,'private-token','initial',4,1),null);
 assert.equal(h.call('guest:find',b.id,'private-token','initial',4,2),1);
 assert.equal(h.call('guest:stop-find',b.id,1),false);assert.equal(b.stops.length,1);
 assert.equal(h.call('guest:stop-find',b.id,2),true);assert.equal(b.stops.length,2);assert.equal(h.writes.length,0);
});

test('reopen accelerator is issued only from focused visible active guest',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');
 const a=h.attach('persist:nova-main').wc,b=h.attach('persist:nova-main').wc;
 assert.equal(h.call('guest:active',a.id,false,1),true);
 const key={type:'keyDown',key:'T',control:true,shift:true};
 const inactive=denyEvent();b.emit('before-input-event',inactive,key);assert.equal(inactive.blocked,false);assert.equal(h.chrome.sent.length,0);
 const repeated=denyEvent();a.emit('before-input-event',repeated,{...key,isAutoRepeat:true});assert.equal(repeated.blocked,false);assert.equal(h.chrome.sent.length,0);
 h.win.focus=false;const blurred=denyEvent();a.emit('before-input-event',blurred,key);assert.equal(blurred.blocked,false);h.win.focus=true;
 const active=denyEvent();a.emit('before-input-event',active,key);assert.equal(active.blocked,true);assert.equal(h.chrome.sent[0][0],'cmd');assert.equal(h.chrome.sent[0][1],'reopen');
});

test('native zoom is owned active guest isolated mode only, bounded/reset and no persist',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');h.call('session:prepare','nova-incog-123456abcdef','incognito');
 const env=h.call('env:create'),p='persist:ultra-'+env.id;h.call('session:prepare',p,'ultra');
 const a=h.attach('persist:nova-main'),b=h.attach('persist:nova-main'),c=h.attach('nova-incog-123456abcdef'),d=h.attach(p),beforeWrites=h.writes.length;
 for(const x of [a,b,c,d]){assert.equal(x.wp.zoomMode,'isolated');assert.equal(x.wp.zoomFactor,1);}
 assert.throws(()=>h.handlers.get('guest:zoom')({sender:a.wc,senderFrame:a.wc.mainFrame},a.wc.id,'in'),/Непроверенный/);
 assert.equal(h.call('guest:zoom',a.wc.id,'in'),null);
 assert.equal(h.call('guest:active',a.wc.id,false,1),true);
 assert.equal(h.call('guest:zoom',a.wc.id,'get'),100);
 assert.equal(h.call('guest:zoom',a.wc.id,'in'),110);
 assert.equal(h.call('guest:zoom',a.wc.id,'in'),125);
 assert.equal(h.call('guest:zoom',b.wc.id,'in'),null);
 assert.equal(h.call('guest:zoom',a.wc.id,9999),null);
 for(const x of [b,c,d])assert.equal(x.wc.zoomFactor,1);
 for(let i=0;i<20;i++)h.call('guest:zoom',a.wc.id,'in');
 assert.equal(a.wc.zoomFactor,2);assert.equal(h.call('guest:zoom',a.wc.id,'in'),200);
 for(let i=0;i<20;i++)h.call('guest:zoom',a.wc.id,'out');
 assert.equal(a.wc.zoomFactor,.5);assert.equal(h.call('guest:zoom',a.wc.id,'out'),50);
 assert.equal(h.call('guest:zoom',a.wc.id,'reset'),100);
 const beforeUnsupported=a.wc.zoomChanges.length;
 for(const outOfBounds of [.25,2.5,NaN,Infinity]){
  a.wc.zoomFactor=outOfBounds;
  for(const action of ['get','in','out','reset'])assert.equal(h.call('guest:zoom',a.wc.id,action),null);
  assert.equal(a.wc.zoomChanges.length,beforeUnsupported);
  assert.ok(Object.is(a.wc.zoomFactor,outOfBounds),'unsupported value is not changed');
 }
 a.wc.zoomFactor=1;
 a.wc.zoomMode='default';const prior=a.wc.zoomChanges.length;
 assert.equal(h.call('guest:zoom',a.wc.id,'in'),null);assert.equal(a.wc.zoomChanges.length,prior);
 a.wc.zoomMode='isolated';a.wc.loadingMain=true;assert.equal(h.call('guest:zoom',a.wc.id,'in'),null);a.wc.loadingMain=false;
 h.win.visible=false;assert.equal(h.call('guest:zoom',a.wc.id,'in'),null);h.win.visible=true;
 h.win.focus=false;assert.equal(h.call('guest:zoom',a.wc.id,'in'),null);h.win.focus=true;
 a.wc.hostWebContents=b.wc;assert.equal(h.call('guest:zoom',a.wc.id,'in'),null);a.wc.hostWebContents=h.chrome;
 a.wc.rejectZoom=true;assert.equal(h.call('guest:zoom',a.wc.id,'in'),null);a.wc.rejectZoom=false;
 assert.equal(h.call('guest:zoom',a.wc.id,'in'),110);
 assert.equal(h.call('guest:active',c.wc.id,false,2),true);assert.equal(h.call('guest:zoom',c.wc.id,'out'),90);
 assert.equal(a.wc.zoomFactor,1.1);assert.equal(b.wc.zoomFactor,1);assert.equal(d.wc.zoomFactor,1);
 const replacement=h.attach('nova-incog-123456abcdef');assert.equal(replacement.wc.zoomFactor,1);
 assert.equal(h.writes.length,beforeWrites);
});
test('zoom keyboard dispatch only for focused visible active guest, no arbitrary native action',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');
 const a=h.attach('persist:nova-main').wc,b=h.attach('persist:nova-main').wc;
 assert.equal(h.call('guest:active',a.id,false,1),true);
 const key={type:'keyDown',key:'=',control:true};
 const inactive=denyEvent();b.emit('before-input-event',inactive,key);assert.equal(inactive.blocked,false);assert.equal(h.chrome.sent.length,0);
 for(const [k,command] of [['+','zoomin'],['=','zoomin'],['-','zoomout'],['0','zoomreset']]){
  const event=denyEvent();a.emit('before-input-event',event,{...key,key:k});assert.equal(event.blocked,true);assert.equal(h.chrome.sent.at(-1)[1],command);
 }
 assert.equal(a.zoomChanges.length,0); // renderer modal/selection guard still applies.
});

test('theme IPC accepts only static approved palette IDs and uses matching chrome title colors',()=>{
 const h=harness(),{palettes}=require('../renderer/themes');
 for(const [id,p] of Object.entries(palettes)){
  assert.equal(h.call('chrome:theme',id),true);assert.equal(h.win.overlay.color,p.colors.bg2);assert.equal(h.win.overlay.symbolColor,p.colors.txt);assert.equal(h.win.overlay.height,44);
 }
 for(const invalid of ['system','__proto__','constructor','#ff0000','url(https://fixture.test)',{},null])assert.equal(h.call('chrome:theme',invalid),false);
 assert.throws(()=>h.handlers.get('chrome:theme')({sender:{},senderFrame:h.chrome.mainFrame},'dark'),/Непроверенный/);
 assert.equal(h.writes.length,0);
});

test('find native result ID zero is valid while negative, null or invalid IDs remain denied',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');const wc=h.attach('persist:nova-main').wc;
 assert.equal(h.call('guest:active',wc.id,true,1),true);
 for(const invalid of [-1,null,NaN,Infinity,'0',.5]){
  wc.overrideFindId=invalid;
  assert.equal(h.call('guest:find',wc.id,'synthetic','initial',1,1),null);
  wc.emit('found-in-page',{}, {requestId:invalid,matches:3,activeMatchOrdinal:1,finalUpdate:true});
  assert.equal(h.chrome.sent.length,0);
 }
 wc.overrideFindId=0;assert.equal(h.call('guest:find',wc.id,'synthetic','initial',2,1),0);
 wc.emit('found-in-page',{}, {requestId:0,matches:2,activeMatchOrdinal:1,finalUpdate:true});
 assert.equal(h.chrome.sent.at(-1)[1].requestId,0);assert.equal(h.chrome.sent.at(-1)[1].generation,2);
});

test('manual vault requires confirmed unlocked trusted chrome, encrypts exact password and retains legacy',()=>{
 const legacy={id:'legacy',origin:'http://old.test',username:'old',pw:'old-cipher',env:'legacy-env',extra:{keep:true},ts:7};
 const h=harness(JSON.stringify({history:[],envs:[],vault:{items:[legacy],extra:'keep'}}));h.native.encryption=true;
 const pass='  Synthetic Unicode 🔒 пароль  ';
 assert.equal(h.call('vault:add','https://fixture.test','account',pass,true).reason,'locked');
 assert.throws(()=>h.handlers.get('vault:add')({sender:{},senderFrame:h.chrome.mainFrame},'https://fixture.test','account',pass,true),/Непроверенный/);
 assert.equal(h.call('vault:setPin','synthetic-pin'),true);
 assert.equal(h.call('vault:add','https://fixture.test','account',pass,false).reason,'confirmation');
 assert.equal(h.call('vault:add','https://fixture.test/path','account',pass,true).reason,'origin');
 assert.equal(h.call('vault:add','https://fixture.test','account','',true).reason,'password');
 assert.equal(h.native.encryptCount,0);
 assert.equal(h.call('vault:add','HTTPS://FIXTURE.TEST:443/','account',pass,true).ok,true);
 const stored=JSON.parse(h.writes.at(-1));assert.deepEqual(stored.vault.items[0],legacy);assert.equal(stored.vault.extra,'keep');
 assert.equal(stored.vault.items[1].origin,'https://fixture.test');assert.ok(stored.vault.items[1].pw);assert.ok(!h.writes.at(-1).includes(pass));
 const entries=h.call('vault:list');const added=entries[1];assert.equal(added.modifiable,true);assert.ok(!Object.hasOwn(added,'pw'));assert.ok(!Object.hasOwn(added,'password'));
 assert.equal(h.call('vault:reveal',added.id,added.revision),pass);
 assert.equal(h.call('vault:add','https://fixture.test','account','another synthetic',true).reason,'duplicate');assert.equal(h.native.encryptCount,1);
 assert.equal(h.call('vault:edit',added.id,added.revision,'https://fixture.test','account','replacement',false).reason,'confirmation');
 assert.equal(h.call('vault:edit',added.id,added.revision,'https://fixture.test','account','replacement',true).ok,true);
 assert.equal(h.call('vault:reveal',added.id,added.revision),null); // stale metadata cannot target newer record
 const latest=h.call('vault:list')[1];assert.equal(h.call('vault:reveal',latest.id,latest.revision),'replacement');
 assert.equal(h.call('vault:remove',latest.id,latest.revision,false),false);
 assert.equal(h.call('vault:remove',latest.id,added.revision,true),false);
 assert.equal(h.call('vault:remove',latest.id,latest.revision,true),true);
 assert.deepEqual(JSON.parse(h.writes.at(-1)).vault.items,[legacy]);
});
test('manual vault rejects encryption/storage failure, blur/hide and ambiguous legacy IDs without mutating data',()=>{
 const legacy={id:'legacy',origin:'https://old.test',username:'old',pw:'old-cipher',env:'preserve',extra:42,ts:7};
 const h=harness(JSON.stringify({history:[],envs:[],vault:{items:[legacy]}}));h.native.encryption=true;assert.equal(h.call('vault:setPin','synthetic-pin'),true);const old=h.call('vault:list')[0];const count=h.writes.length;
 h.native.failEncrypt=true;assert.equal(h.call('vault:edit',old.id,old.revision,'https://new.test','new','secret',true).reason,'encryption');assert.equal(h.writes.length,count);
 h.native.failEncrypt=false;h.native.failDecrypt=true;assert.equal(h.call('vault:reveal',old.id,old.revision),null);h.native.failDecrypt=false;
 h.win.emit('hide');assert.equal(h.call('vault:add','https://new.test','','secret',true).reason,'locked');assert.equal(h.call('vault:unlock','synthetic-pin'),true);
 h.win.visible=false;assert.equal(h.call('vault:edit',old.id,old.revision,'https://new.test','new','secret',true).reason,'locked');h.win.visible=true;
 h.native.failWrite=true;assert.equal(h.call('vault:edit',old.id,old.revision,'https://new.test','new','secret',true).reason,'storage');assert.equal(h.writes.length,count);assert.deepEqual(JSON.parse(h.writes.at(-1)).vault.items,[legacy]);assert.equal(h.call('vault:status').available,false);
 const dup=harness(JSON.stringify({history:[],envs:[],vault:{items:[legacy,{...legacy,username:'other'}]}}));dup.native.encryption=true;assert.equal(dup.call('vault:setPin','synthetic-pin'),true);
 const list=dup.call('vault:list');assert.equal(list.length,2);assert.ok(list.every(x=>x.modifiable===false&&x.id===null));
 assert.equal(dup.call('vault:reveal','legacy',0),null);assert.equal(dup.call('vault:remove','legacy',0,true),false);assert.equal(dup.call('vault:edit','legacy',0,'https://new.test','a','secret',true).reason,'stale');
 assert.equal(JSON.parse(dup.writes.at(-1)).vault.items.length,2);
});
test('manual vault cap protects legacy records and allows explicit edit preserving other metadata',()=>{
 const entries=Array.from({length:1000},(_,i)=>({id:'id'+i,origin:'https://old.test',username:'account'+i,pw:'old-cipher',env:'preserve',extra:7}));
 const h=harness(JSON.stringify({history:[],envs:[],vault:{items:entries}}));h.native.encryption=true;assert.equal(h.call('vault:setPin','synthetic-pin'),true);
 assert.equal(h.call('vault:add','https://new.test','new','secret',true).reason,'capacity');
 const item=h.call('vault:list')[0];assert.equal(h.call('vault:edit',item.id,item.revision,'https://old.test','account0','secret',true).ok,true);
 const saved=JSON.parse(h.writes.at(-1)).vault.items;
 assert.equal(saved.length,1000);assert.equal(saved[0].env,'preserve');assert.equal(saved[0].extra,7);assert.deepEqual(saved[1],entries[1]);
});

test('malformed legacy site with embedded credentials is preserved but never exposed or mutable',()=>{
 const bad={id:'bad',origin:'https://old-user:old-secret@old.test/path?q=hidden',username:'old',pw:'cipher'};
 const h=harness(JSON.stringify({history:[],envs:[],vault:{items:[bad]}}));h.native.encryption=true;assert.equal(h.call('vault:setPin','synthetic-pin'),true);
 const item=h.call('vault:list')[0];assert.equal(item.modifiable,false);assert.equal(item.origin,'');assert.equal(item.id,null);assert.ok(!JSON.stringify(item).includes('old-secret'));
 assert.equal(h.call('vault:reveal','bad',0),null);assert.equal(h.call('vault:remove','bad',0,true),false);
 assert.deepEqual(JSON.parse(h.writes.at(-1)).vault.items,[bad]);
});

test('guest address and tab accelerators route only actual focused active owned input',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');
 const a=h.attach('persist:nova-main').wc,b=h.attach('persist:nova-main').wc;
 assert.equal(h.call('guest:active',a.id,false,1),true);
 const key={type:'keyDown',key:'L',control:true};
 const emit=(wc,input)=>{const ev=denyEvent();wc.emit('before-input-event',ev,input);return ev.blocked;};
 assert.equal(emit(b,key),false);
 a.focus=false;assert.equal(emit(a,key),false);a.focus=true;
 h.win.visible=false;assert.equal(emit(a,key),false);h.win.visible=true;
 h.win.focus=false;assert.equal(emit(a,key),false);h.win.focus=true;
 for(const input of [{...key,isAutoRepeat:true},{...key,alt:true},{...key,shift:true},{type:'keyDown',key:'Tab'},{type:'keyDown',key:'Escape'},{type:'keyDown',key:'Tab',shift:true},{type:'keyDown',key:'Tab',control:true,meta:true}])assert.equal(emit(a,input),false);
 assert.equal(h.chrome.sent.length,0);
 assert.equal(emit(a,key),true);assert.deepEqual(h.chrome.sent.at(-1),['cmd','addr']);
 assert.equal(emit(a,{type:'keyDown',key:'Tab',control:true}),true);assert.deepEqual(h.chrome.sent.at(-1),['cmd','next']);
 assert.equal(emit(a,{type:'keyDown',key:'Tab',control:true,shift:true}),true);assert.deepEqual(h.chrome.sent.at(-1),['cmd','prev']);
 assert.equal(h.call('guest:active',b.id,false,2),true);assert.equal(emit(a,key),false);
 assert.equal(h.writes.length,0); // only routes chrome command; no guest/network/persist operation.
});

function bookmarkCommit(wc,url,code=200){
 wc.emit('did-start-navigation',{url,isMainFrame:true,isSameDocument:false});wc.url=url;wc.loadingMain=false;
 wc.emit('did-navigate',{},url,code);
}
test('ordinary bookmark uses native confirmed commit and one-use active/focus capability, no private or guest capture',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');h.call('session:prepare','nova-incog-123456abcdef','incognito');
 const env=h.call('env:create'),part='persist:ultra-'+env.id;h.call('session:prepare',part,'ultra');
 const a=h.attach('persist:nova-main').wc,b=h.attach('persist:nova-main').wc,c=h.attach('nova-incog-123456abcdef').wc,d=h.attach(part).wc;
 assert.throws(()=>h.handlers.get('bookmark:prepare')({sender:c,senderFrame:c.mainFrame},c.id,0),/Непроверенный/);
 assert.equal(h.call('guest:active',a.id,false,0),true);
 assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable'); // no native commit
 bookmarkCommit(a,'https://a.test/path?x=1',-1);assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable');
 bookmarkCommit(a,'https://a.test/path?x=1');a.title='Example\u202e title';
 assert.equal(h.call('bookmark:prepare',a.id,1).reason,'unavailable');
 assert.equal(h.call('bookmark:prepare',b.id,0).reason,'unavailable');
 a.loadingMain=true;assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable');a.loadingMain=false;
 h.win.focus=false;assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable');h.win.focus=true;
 a.url='https://other.test/';assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable');a.url='https://a.test/path?x=1';
 let p=h.call('bookmark:prepare',a.id,0);assert.equal(p.ok,true);assert.equal(p.url,'https://a.test/path?x=1');assert.equal(p.title,'Example  title');
 assert.equal(h.call('bookmark:add',p.token,'Saved',false).reason,'stale');assert.equal(h.call('bookmark:add',p.token,'Saved',true).reason,'stale');
 p=h.call('bookmark:prepare',a.id,0);bookmarkCommit(a,'https://a.test/path?x=1');assert.equal(h.call('bookmark:add',p.token,'Saved',true).reason,'stale');
 p=h.call('bookmark:prepare',a.id,0);h.call('guest:active',b.id,false,0);h.call('guest:active',a.id,false,0);assert.equal(h.call('bookmark:add',p.token,'Saved',true).reason,'stale');
 p=h.call('bookmark:prepare',a.id,0);h.win.emit('blur');assert.equal(h.call('bookmark:add',p.token,'Saved',true).reason,'stale');
 p=h.call('bookmark:prepare',a.id,0);h.call('bookmark:cancel',p.token);assert.equal(h.call('bookmark:add',p.token,'Saved',true).reason,'stale');
 for(const privateGuest of [c,d]){
  h.call('guest:active',privateGuest.id,false,0);bookmarkCommit(privateGuest,'https://private-secret.test/');
  assert.equal(h.call('bookmark:prepare',privateGuest.id,0).reason,'unavailable');assert.equal(h.call('bookmark:list',privateGuest.id,0,'').reason,'unavailable');
 }
 assert.equal(h.native.bookmarkWrites.length,0);
 h.call('guest:active',a.id,false,0);p=h.call('bookmark:prepare',a.id,0);
 assert.equal(h.call('bookmark:add',p.token,'Saved',true).ok,true);assert.equal(h.call('bookmark:add',p.token,'Again',true).reason,'stale');
 const saved=JSON.parse(h.native.bookmarkWrites[0]);assert.equal(saved.items[0].url,'https://a.test/path?x=1');assert.ok(!h.native.bookmarkWrites[0].includes('private-secret'));
 assert.equal(h.writes.length,1); // only explicit Ultra creation touched old metadata
});
test('bookmark list/edit/delete are ordinary-only, revision and activation bound and explicit confirmation',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');const a=h.attach('persist:nova-main').wc,b=h.attach('persist:nova-main').wc;
 h.call('guest:active',a.id,false,0);bookmarkCommit(a,'https://fixture.test/page');
 let p=h.call('bookmark:prepare',a.id,0);assert.equal(h.call('bookmark:add',p.token,'Original',true).ok,true);
 p=h.call('bookmark:prepare',a.id,0);assert.equal(h.call('bookmark:add',p.token,'Duplicate',true).reason,'duplicate');
 const list=h.call('bookmark:list',a.id,0,'fixture');assert.equal(list.items.length,1);const item=list.items[0];
 assert.equal(h.call('bookmark:list',a.id,0,'x'.repeat(257)).reason,'invalid');
 assert.equal(h.call('bookmark:edit',a.id,0,list.activation,item.id,list.revision,'New',false).reason,'stale');
 h.call('guest:active',b.id,false,0);h.call('guest:active',a.id,false,0);
 assert.equal(h.call('bookmark:edit',a.id,0,list.activation,item.id,list.revision,'New',true).reason,'stale');
 const next=h.call('bookmark:list',a.id,0,'');assert.equal(h.call('bookmark:edit',a.id,0,next.activation,item.id,next.revision,'New',true).ok,true);
 assert.equal(h.call('bookmark:remove',a.id,0,next.activation,item.id,next.revision,true).reason,'stale');
 const latest=h.call('bookmark:list',a.id,0,'new');assert.equal(latest.items[0].title,'New');
 assert.equal(h.call('bookmark:remove',a.id,0,latest.activation,item.id,latest.revision,false).reason,'stale');
 h.native.failBookmarkWrite=true;assert.equal(h.call('bookmark:remove',a.id,0,latest.activation,item.id,latest.revision,true).reason,'storage');
 assert.equal(h.native.bookmarkWrites.length,2);const readonly=h.call('bookmark:list',a.id,0,'');assert.equal(readonly.readOnly,true);assert.equal(readonly.items.length,1);assert.equal(h.writes.length,0);
});
test('main bookmark state ignores subframe, failed or mismatched native event and clears on renderer loss',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');const a=h.attach('persist:nova-main').wc;h.call('guest:active',a.id,false,0);
 a.emit('did-start-navigation',{url:'https://main.test/',isMainFrame:true});a.url='https://main.test/';
 a.emit('did-navigate',{},'https://stale.test/',200);assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable');
 a.emit('did-navigate',{},'https://main.test/',200);assert.equal(h.call('bookmark:prepare',a.id,0).ok,true);
 a.emit('did-start-navigation',{url:'https://subframe.test/',isMainFrame:false});assert.equal(h.call('bookmark:prepare',a.id,0).ok,true);
 a.emit('did-start-navigation',{url:'https://main.test/#next',isMainFrame:true,isSameDocument:true});a.url='https://main.test/#next';a.emit('did-navigate-in-page',{},a.url,true);assert.equal(h.call('bookmark:prepare',a.id,0).url,a.url);
 a.emit('did-start-navigation',{url:'https://failed.test/',isMainFrame:true});a.url='https://failed.test/';a.emit('did-fail-load',{},-105,'fixture','https://failed.test/',true);assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable');
 bookmarkCommit(a,'https://main.test/');const p=h.call('bookmark:prepare',a.id,0);a.emit('render-process-gone');assert.equal(h.call('bookmark:add',p.token,'No',true).reason,'stale');
 assert.equal(h.call('bookmark:prepare',a.id,0).reason,'unavailable');
});

test('bookmark confirmation expires and does not create data even if the same page remains active',()=>{
 const h=harness(undefined,{clock:true});h.call('session:prepare','persist:nova-main','normal');const a=h.attach('persist:nova-main').wc;h.call('guest:active',a.id,false,0);bookmarkCommit(a,'https://fixture.test/');
 const p=h.call('bookmark:prepare',a.id,0);assert.equal(p.ok,true);h.native.now+=30001;
 assert.equal(h.call('bookmark:add',p.token,'Too late',true).reason,'stale');assert.equal(h.native.bookmarkWrites.length,0);
});

test('guest Ctrl+D only emits bookmark action for visible focused active committed normal page',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');h.call('session:prepare','nova-incog-123456abcdef','incognito');
 const a=h.attach('persist:nova-main').wc,c=h.attach('nova-incog-123456abcdef').wc;const key={type:'keyDown',key:'D',control:true};
 h.call('guest:active',a.id,false,0);let ev=denyEvent();a.emit('before-input-event',ev,key);assert.equal(ev.blocked,true);assert.equal(h.chrome.sent.at(-1)[1],'bookmark-unavailable');
 bookmarkCommit(a,'https://ordinary.test/');ev=denyEvent();a.emit('before-input-event',ev,key);assert.equal(ev.blocked,true);assert.equal(h.chrome.sent.at(-1)[1],'bookmark');
 const count=h.chrome.sent.length;const verifyIgnored=wc=>{const event=denyEvent();wc.emit('before-input-event',event,key);assert.equal(event.blocked,false);assert.equal(h.chrome.sent.length,count);};
 verifyIgnored(c);a.focus=false;verifyIgnored(a);a.focus=true;
 h.win.focus=false;verifyIgnored(a);h.win.focus=true;h.win.visible=false;verifyIgnored(a);h.win.visible=true;
 a.hostWebContents=c;verifyIgnored(a);a.hostWebContents=h.chrome;
 a.destroyed=true;verifyIgnored(a);a.destroyed=false;
 ev=denyEvent();a.emit('before-input-event',ev,key);assert.equal(ev.blocked,true);assert.equal(h.chrome.sent.at(-1)[1],'bookmark');
 h.call('guest:active',c.id,false,0);bookmarkCommit(c,'https://private.test/');ev=denyEvent();c.emit('before-input-event',ev,key);assert.equal(ev.blocked,true);assert.equal(h.chrome.sent.at(-1)[1],'bookmark-unavailable');assert.equal(h.native.bookmarkWrites.length,0);
});

test('error Back IPC requires trusted active owned idle guest and exact current/back native history entries',()=>{
 const h=harness();h.call('session:prepare','persist:nova-main','normal');const a=h.attach('persist:nova-main').wc,b=h.attach('persist:nova-main').wc;
 const failed='https://failed.test/',target='https://prior.test/';let calls=0,index=1,actualTarget=target,currentEntry=failed;
 a.url=failed;a.navigationHistory={getActiveIndex:()=>index,canGoBack:()=>true,getEntryAtIndex:i=>({url:i===index?currentEntry:actualTarget}),goBack:()=>{calls++;}};
 assert.throws(()=>h.handlers.get('guest:recover-back')({sender:a,senderFrame:a.mainFrame},a.id,failed,target),/Непроверенный/);
 assert.equal(h.call('guest:recover-back',a.id,failed,target),false);assert(h.call('guest:active',a.id,false,1));
 assert.equal(h.call('guest:recover-back',b.id,failed,target),false);
 a.loadingMain=true;assert.equal(h.call('guest:recover-back',a.id,failed,target),false);a.loadingMain=false;
 h.win.visible=false;assert.equal(h.call('guest:recover-back',a.id,failed,target),false);h.win.visible=true;
 actualTarget='https://different.test/';assert.equal(h.call('guest:recover-back',a.id,failed,target),false);actualTarget=target;
 currentEntry='https://different.test/';assert.equal(h.call('guest:recover-back',a.id,failed,target),false);currentEntry=failed;
 assert.equal(h.call('guest:recover-back',a.id,failed,'about:blank'),false);assert.equal(calls,0);
 assert.equal(h.call('guest:recover-back',a.id,failed,target),true);assert.equal(calls,1);
});


const flushStartup=()=>new Promise(resolve=>setImmediate(resolve));
test('startup interface: rejected local load must report generic fatal error and exit once',async()=>{
 const h=harness(undefined,{initialHidden:true,loadPending:true});
 assert.equal(h.win.visible,false);
 h.startup.rejectLoad(new Error('synthetic sensitive path must not appear'));
 await flushStartup();
 assert.equal(h.startup.errors.length,1,'rejected local interface load was not reported');
 assert.deepEqual(h.startup.exits,[1],'unusable hidden startup must terminate with nonzero status');
 assert.doesNotMatch(h.startup.errors[0].message,/synthetic|sensitive path/i);
 h.win.emit('ready-to-show');
 assert.equal(h.startup.shows,0,'fatal window must never be shown by a late ready event');
 assert.equal(h.startup.errors.length,1);
 h.win.destroyed=true;h.app.emit('window-all-closed');
 assert.equal(h.startup.quits,0,'fatal exit must not request normal quit again');
 assert.deepEqual(h.startup.exits,[1]);
});
test('startup interface: constructor and synchronous local load failure report and exit',()=>{
 for(const option of ['windowConstructorError','loadFileThrows']){
  let h;assert.doesNotThrow(()=>{h=harness(undefined,{initialHidden:true,[option]:true});},option);
  assert.deepEqual(h.startup.exits,[1],option);
  assert.equal(h.startup.errors.length,1,option);
  assert.doesNotMatch(h.startup.errors[0].message,/synthetic/i);
  assert.equal(h.startup.shows,0,option);
 }
});
test('startup interface: normal load is shown and ordinary Windows close requests quit',async()=>{
 const h=harness(undefined,{initialHidden:true,loadPending:true});
 assert.equal(h.win.visible,false);
 h.startup.resolveLoad();await flushStartup();
 h.win.emit('ready-to-show');assert.equal(h.startup.shows,1);assert.equal(h.win.visible,true);
 assert.equal(h.startup.errors.length,0);assert.deepEqual(h.startup.exits,[]);
 h.win.destroyed=true;h.app.emit('window-all-closed');
 assert.equal(h.startup.quits,1);assert.deepEqual(h.startup.exits,[]);
});
test('startup interface: closing while initial load is pending ignores late rejection and ready event',async()=>{
 const h=harness(undefined,{initialHidden:true,loadPending:true});
 h.win.destroyed=true;h.app.emit('window-all-closed');
 h.startup.rejectLoad(new Error('synthetic cancelled start'));await flushStartup();
 h.win.emit('ready-to-show');
 assert.equal(h.startup.quits,1);assert.deepEqual(h.startup.exits,[]);
 assert.equal(h.startup.errors.length,0);
 assert.equal(h.startup.shows,0,'destroyed window must not be shown by a late ready event');
});
