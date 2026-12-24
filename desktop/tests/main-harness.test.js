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
function harness(fixture){
 const app=new EventEmitter(),handlers=new Map(),parts=new Map(),guests=[],windows=[];
 const chromeFile=path.resolve(__dirname,'../renderer/index.html');
 const startFile=pathToFileURL(path.resolve(__dirname,'../renderer/start.html')).href;
 const appPath='/synthetic-only';
 Object.assign(app,{requestSingleInstanceLock:()=>true,setAppUserModelId(){},setName(){},setPath(){},whenReady:()=>({then(fn){fn();}}),getVersion:()=> 'qa',getPath:()=>appPath,quit(){}});
 class WC extends EventEmitter{
  constructor(s=null,type='webview'){super();this.session=s;this.type=type;this.url='https://a.test/p';this.mainFrame={url:this.url};this.focus=true;this.destroyed=false;}
  setWindowOpenHandler(h){this.popup=h;} setWebRTCIPHandlingPolicy(v){this.webrtc=v;} getType(){return this.type;} getURL(){return this.url;}
  isDestroyed(){return this.destroyed;} isFocused(){return this.focus;} close(){this.destroyed=true;}
  send(){}
 }
 class BW extends EventEmitter{
  constructor(options){super();this.options=options;this.webContents=new WC(null,'window');windows.push(this);}
  setMenuBarVisibility(){} loadFile(f){this.webContents.url=pathToFileURL(f).href;this.webContents.mainFrame.url=this.webContents.url;}
  isDestroyed(){return false;}isFocused(){return true;}
  static getAllWindows(){return windows;}
 }
 class Session extends EventEmitter{
  constructor(){super();this.webRequest={onBeforeRequest:h=>this.before=h,onHeadersReceived:h=>this.recv=h,onBeforeSendHeaders:h=>this.sendHeaders=h};}
  setPermissionCheckHandler(h){this.check=h;}setPermissionRequestHandler(h){this.request=h;}
  setDevicePermissionHandler(h){this.device=h;}setDisplayMediaRequestHandler(h){this.capture=h;}
  async clearStorageData(){} async clearCache(){} async clearHostResolverCache(){} async clearAuthCache(){}
 }
 const native={answer:1,save:null,prompts:[],downloads:[]};
 const electron={app,BrowserWindow:BW,ipcMain:{handle:(c,h)=>handlers.set(c,h)},session:{fromPartition:p=>{if(!parts.has(p))parts.set(p,new Session());return parts.get(p);}},
  safeStorage:{isEncryptionAvailable:()=>false,getSelectedStorageBackend:()=> 'basic_text'},dialog:{showMessageBox:async(_w,d)=>{native.prompts.push(d.message);if(native.gate)await native.gate;return {response:native.answer};},showSaveDialogSync:(_w,o)=>{native.downloads.push(o);return native.save;}},
  Menu:{setApplicationMenu(){},buildFromTemplate:()=>({popup(){}})},clipboard:{},webContents:{getAllWebContents:()=>guests}};
 const writes=[];const fakeFs={existsSync(){return false;},mkdirSync(){},readFileSync(){if(fixture!==undefined)return fixture;throw Object.assign(Error('fixture absent'),{code:'ENOENT'});},writeFileSync(_path,v){writes.push(v);},renameSync(){}};
 const req=id=>id==='electron'?electron:id==='fs'?fakeFs:id==='./security'?require('../security'):require(id);
 vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../main.js'),'utf8'),{require:req,__dirname:path.resolve(__dirname,'..'),console,Buffer,URL,setTimeout,clearTimeout,process:{platform:'win32'}},{filename:'main.js'});
 const chrome=windows[0].webContents,evt={sender:chrome,senderFrame:chrome.mainFrame};
 function call(name,...args){return handlers.get(name)(evt,...args);}
 function attach(partition,src=startFile){
  const ev={blocked:false,preventDefault(){this.blocked=true;}},wp={preload:'bad',preloadURL:'bad',nodeIntegration:true,webSecurity:false,allowRunningInsecureContent:true},params={partition,src,allowpopups:true};
  chrome.emit('will-attach-webview',ev,wp,params);
  if(ev.blocked)return {ev,wp,params};
  const wc=new WC(parts.get(partition));guests.push(wc);app.emit('web-contents-created',{},wc);chrome.emit('did-attach-webview',{},wc);
  return {ev,wp,params,wc,s:parts.get(partition)};
 }
 return {app,handlers,parts,guests,chrome,call,attach,native,chromeFile,startFile,writes};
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
 for(const data of ['{broken',JSON.stringify({history:[],envs:[],vault:{items:{malformed:true}}})]){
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
