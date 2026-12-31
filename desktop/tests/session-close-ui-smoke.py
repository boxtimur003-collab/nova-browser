"""Actual chrome DOM; controlled WebView events, no external traffic or account."""
import functools,json,os,pathlib,threading
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]/'renderer'
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(ROOT)));threading.Thread(target=srv.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{srv.server_port}'
mock=r'''
(() => {
 let blockPrepare=false,pendingPrepare=[];let id=0;const history=[],envs=[],listeners={},requests=[];let rapidA=0;const failures=new Set(['https://offline.test/']);
 window.__navFixture={blockPrepare:()=>blockPrepare=true,pendingPrepare,releasePrepare:()=>{blockPrepare=false;pendingPrepare.splice(0).forEach(f=>f(true));},history,requests,failures,prepareGate:null,emit:(type,props)=>document.querySelector('webview.active')?.fixtureEmit(type,props)};
 window.nova={info:async()=>({startUrl:BASE+'/start.html',version:'qa'}),theme:async()=>true,prepare:()=>blockPrepare?new Promise(r=>pendingPrepare.push(r)):Promise.resolve(true),incogReset:async()=>true,
 envs:{list:async()=>envs,create:async()=>{const e={id:'123456789abc',name:'Ultra fixture',color:'#7C5CFF'};envs.push(e);return e;},touch:async()=>true},
 recoverBack:async(id,failed,target)=>document.querySelector('webview.active')?.fixtureRecoverBack(id,failed,target)===true,
 history:{add:async(url,title)=>{history.push({url,title});return true},list:async()=>history,clear:async()=>true},vault:{status:async()=>({available:false}),lock:async()=>true},on:(event,fn)=>listeners[event]=fn};
 const old=document.createElement.bind(document);
 document.createElement=function(tag,...rest){const node=old(tag,...rest);if(tag.toLowerCase()!=='webview')return node;
 const own=++id,stack=[];let index=-1,live=null,mainLoading=false,controlled=[];
 const emit=(type,props={})=>{const e=new Event(type);Object.assign(e,props);node.dispatchEvent(e)};node.fixtureEmit=emit;node.fixtureControlled=controlled;node.fixtureState=(url,loading)=>{live=url;mainLoading=loading};
 function nav(url,add=true){requests.push(url);const trial=url==='https://rapid-a.test/'?++rapidA:0;return new Promise((resolve,reject)=>queueMicrotask(()=>{
  mainLoading=true;emit('did-start-navigation',{url,isMainFrame:true,isInPlace:false});emit('did-start-loading');emit('dom-ready');
  const complete=()=>{
   if(failures.has(url)||trial===1){if(add){stack.splice(index+1);stack.push(url);index=stack.length-1;}mainLoading=false;emit('page-title-updated',{title:'ERROR_TITLE_MUST_NOT_ENTER_HISTORY'});emit('did-fail-load',{isMainFrame:true,validatedURL:url,errorCode:-105,errorDescription:'RAW_NETWORK_DETAIL_DO_NOT_SHOW'});emit('did-stop-loading');reject(new Error("Error invoking remote method 'GUEST_VIEW_MANAGER_CALL': Error: ERR_NAME_NOT_RESOLVED (-105) loading '"+url+"'"));return;}
   if(add){stack.splice(index+1);stack.push(url);index=stack.length-1;}
   mainLoading=false;emit('did-navigate',{url,isMainFrame:true});emit('page-title-updated',{title:url.startsWith(BASE+'/start.html')?'Новая вкладка':'Synthetic page'});emit('did-stop-loading');resolve();
  };
  if(trial)setTimeout(complete,trial===1?260:460);else complete();
 }));}
 const set=node.setAttribute.bind(node);node.setAttribute=(k,v)=>{set(k,v);if(k==='src')nav(v).catch(()=>{});};
 node.loadURL=u=>{if(!u.includes('deferred-'))return nav(u);return new Promise((resolve,reject)=>{controlled.push({url:u,resolve,reject});mainLoading=true;emit('did-start-navigation',{url:u,isMainFrame:true});emit('did-start-loading');});};node.getURL=()=>live||stack[index];node.isLoadingMainFrame=()=>mainLoading;node.getTitle=()=> 'Synthetic page';node.getWebContentsId=()=>node.fixtureOverrideId??own;node.canGoBack=()=>index>0;node.canGoForward=()=>index<stack.length-1;
 node.fixtureRecoverBack=(guestId,failed,target)=>{if(guestId!==own||mainLoading||stack[index]!==failed||stack[index-1]!==target)return false;nav(stack[--index],false).catch(()=>{});return true;};node.fixtureCommands=[];node.goBack=()=>{node.fixtureCommands.push('back');return nav(stack[--index],false).catch(()=>{})};node.goForward=()=>{node.fixtureCommands.push('forward');return nav(stack[++index],false).catch(()=>{})};node.reload=()=>{node.fixtureCommands.push('reload');return nav(stack[index],false).catch(()=>{})};node.stop=()=>{mainLoading=false;emit('did-stop-loading')};node.openDevTools=()=>{};node.focus=()=>{};return node;};
})();
'''.replace('BASE',json.dumps(base))

# Chromium exercises actual app chrome, simulated native readiness, synthetic pages only.
import sys
baseline='--baseline' in sys.argv
failures=[]
with sync_playwright() as pw:
 for w,h in [(390,740),(768,720),(1280,800)]:
  browser=pw.chromium.launch(executable_path=os.environ.get('TIMUR_CHROMIUM'),args=['--disable-dev-shm-usage']+(['--no-sandbox','--single-process','--no-zygote'] if os.environ.get('TIMUR_SYNTHETIC_CONTAINER')=='1' else []))
  p=browser.new_page(viewport={'width':w,'height':h});errors=[];blocked=[]
  p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else (blocked.append(r.request.url),r.abort()));p.add_init_script(mock);p.goto(base+'/index.html');p.wait_for_function('()=>!S.hydrating&&cur()?.ready')
  def check(ok,label):
   print(('PASS' if ok else 'FAIL')+f' {w} {label}',flush=True)
   if not ok:failures.append((w,label))
  def state():return p.evaluate("JSON.parse(localStorage.getItem('nova.session'))")
  def close_last_pending():
   p.evaluate('__navFixture.blockPrepare()')
   p.locator('.tab.active .tx').click()
   p.wait_for_function('()=>S.tabs.length===0&&__navFixture.pendingPrepare.length===1')
  # Actual address and close button, native blank-tab preparation is deliberately delayed.
  p.locator('#addr').fill('https://closed-page.test/')
  p.locator('#addr').press('Enter')
  p.wait_for_function("()=>cur()?.committedUrl==='https://closed-page.test/'")
  assert state()['list'][0]['url']=='https://closed-page.test/'
  close_last_pending()
  check(state()=={'list':[],'active':0},'explicit final-tab close checkpoint saved before native replacement')
  p.reload();p.wait_for_function('()=>!S.hydrating&&cur()?.ready')
  check(p.evaluate("S.tabs.length===1&&isStart(cur().url)"),'restart during replacement does not resurrect closed page')
  # Complete normal replacement; final checkpoint still has one ordinary blank.
  p.locator('#addr').fill('https://second-page.test/')
  p.locator('#addr').press('Enter');p.wait_for_function("()=>cur()?.committedUrl==='https://second-page.test/'")
  close_last_pending()
  p.evaluate('__navFixture.releasePrepare()')
  p.wait_for_function('()=>S.tabs.length===1&&cur()?.ready')
  check(state()['list']==[{'mode':'normal','env':None,'url':None}],'completed replacement saves ordinary blank')
  # Invalid entries remain protected: the existing guarded persist() is still used.
  invalid=json.dumps({'list':[{'mode':'normal','url':'https://valid-page.test/'},{'mode':'ultra','env':'missing','url':None}],'active':0},separators=(',',':'))
  p.evaluate('(raw)=>localStorage.setItem("nova.session",raw)',invalid);p.reload();p.wait_for_function('()=>!S.hydrating&&S.sessionReadOnly&&cur()?.ready')
  close_last_pending()
  check(p.evaluate("localStorage.getItem('nova.session')") == invalid,'unrecoverable checkpoint remains protected during last-tab close')
  p.evaluate('__navFixture.releasePrepare()');p.wait_for_function('()=>S.tabs.length===1&&cur()?.ready')
  check(p.evaluate("localStorage.getItem('nova.session')") == invalid,'unrecoverable checkpoint remains protected after replacement')
  check(not errors and not blocked,'no outbound traffic or renderer errors')
  browser.close()
srv.shutdown()
if baseline:
 assert len(failures)==6,failures
 print('BASELINE REPRODUCED final checkpoint and restart failures at all three viewports')
else:
 assert not failures,failures
 print('CANDIDATE PASS all checks')
