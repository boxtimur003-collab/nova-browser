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
 let id=0;const history=[],envs=[],listeners={},requests=[];let rapidA=0;const failures=new Set(['https://offline.test/']);
 window.__navFixture={history,requests,failures,prepareGate:null,deferred:false,prepares:[],command:(c)=>listeners.cmd(c),emit:(type,props)=>document.querySelector('webview.active')?.fixtureEmit(type,props)};
 window.nova={info:async()=>({startUrl:BASE+'/start.html',version:'qa'}),theme:async()=>true,prepare:async()=>{if(__navFixture.deferred)await new Promise((resolve,reject)=>__navFixture.prepares.push({resolve,reject}));if(__navFixture.prepareGate)await __navFixture.prepareGate;return true},incogReset:async()=>true,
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


# Never touch actual sites, app accounts, or persisted user data.
# The same released app.js, HTML and CSS are exercised in Chromium. Only
# native Electron/WebView calls are replaced with a controlled synthetic IPC.
import sys
baseline='--baseline' in sys.argv
failures=[]
with sync_playwright() as pw:
 for w,h in [(390,740),(768,720),(1280,800)]:
  browser=pw.chromium.launch(executable_path=os.environ.get('TIMUR_CHROMIUM'),args=['--disable-dev-shm-usage']+(['--no-sandbox','--single-process','--no-zygote'] if os.environ.get('TIMUR_SYNTHETIC_CONTAINER')=='1' else []))
  p=browser.new_page(viewport={'width':w,'height':h});errors=[];blocked=[];p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else (blocked.append(r.request.url),r.abort()));p.add_init_script(mock);p.goto(base+'/index.html');p.wait_for_selector('.tab.active');p.wait_for_function('cur()?.ready===true')
  def check(ok,label):
   if not ok:
    failures.append(f'{w}x{h}: {label}')
    print(f'FAIL {w}x{h}: {label}',flush=True)
   else: print(f'PASS {w}x{h}: {label}',flush=True)
  def active():return p.evaluate('cur().id')
  def count():return p.evaluate('S.tabs.length')
  def queue():return p.evaluate('__navFixture.prepares.length')
  def wait_pending(n):p.wait_for_function('n=>__navFixture.prepares.length===n',arg=n)
  def resolve(i):p.evaluate('i=>__navFixture.prepares[i].resolve()',i);p.wait_for_timeout(30)
  def reject(i):p.evaluate("i=>__navFixture.prepares[i].reject(new Error('synthetic unavailable'))",i);p.wait_for_timeout(30)
  def clicked_tab(i):p.locator(f'#tabs [data-id="{i}"]').click()
  def ready(n):p.wait_for_function('n=>S.tabs.length===n&&cur()?.ready===true',arg=n)
  old=active()
  p.locator('#newtab').click();ready(2);second=active()
  p.evaluate('__navFixture.deferred=true')
  i=queue();p.locator('#newtab').click();wait_pending(i+1)
  clicked_tab(old);check(active()==old,'user selected existing tab')
  p.locator('#addr').fill('не отправленный запрос')
  resolve(i);ready(3);check(active()==old,'pending plus must not steal active selection')
  check(p.locator('#addr').input_value()=='не отправленный запрос','pending background tab preserves live address typing')
  # A later explicit request should win whether preparation resolves in order
  # or out of order. All created tabs remain ordinary and separate.
  chosen=active();initial=count();i=queue()
  p.locator('#newtab').click();wait_pending(i+1)
  p.evaluate("__navFixture.command('newtab')");wait_pending(i+2)
  resolve(i+1);ready(initial+1);latest=active();check(latest!=chosen,'later Ctrl+T selected when resolved')
  resolve(i);ready(initial+2);check(active()==latest,'older plus completion does not steal focus')
  chosen=active();initial=count();i=queue()
  p.locator('#newtab').click();wait_pending(i+1)
  p.evaluate("__navFixture.command('newtab')");wait_pending(i+2)
  resolve(i);ready(initial+1);check(active()==chosen,'older completion remains background while later request waits')
  resolve(i+1);ready(initial+2);check(active()!=chosen,'later completion selects its new tab')
  # The exact native command uses the same user-intent gate when opened alone.
  initial=count();i=queue();p.evaluate("__navFixture.command('newtab')");wait_pending(i+1)
  clicked_tab(old);resolve(i);ready(initial+1);check(active()==old,'pending Ctrl+T respects subsequent tab selection')
  # A failed newer request must not unexpectedly bring an older pending
  # request forward. The earlier request is still completed in background.
  initial=count();i=queue();p.locator('#newtab').click();wait_pending(i+1);p.locator('#newtab').click();wait_pending(i+2)
  reject(i+1);resolve(i);ready(initial+1);check(active()==old,'failure of later request does not activate obsolete request')
  # A single ordinary request still opens and activates normally.
  initial=count();i=queue();p.locator('#newtab').click();wait_pending(i+1);resolve(i);ready(initial+1);check(active()!=old,'single request activates normally')
  # A selection change away and back still invalidates stale activation.
  chosen=active();initial=count();i=queue();p.locator('#newtab').click();wait_pending(i+1);clicked_tab(old);clicked_tab(chosen);resolve(i);ready(initial+1);check(active()==chosen,'selection round trip does not activate stale request')
  # Both ordinary menu commands must preserve selection, not just toolbar.
  for button in ('#newmenu','#mainmenu'):
   initial=count();i=queue();p.locator(button).click();p.get_by_role('menuitem',name='Новая вкладка',exact=True).click();wait_pending(i+1)
   target=old if active()!=old else second
   clicked_tab(target);resolve(i);ready(initial+1);check(active()==target,f'{button} ordinary request respects later tab selection')
  check(p.evaluate("S.tabs.every(t=>t.mode==='normal' && t.partition==='persist:nova-main')"),'ordinary scope unchanged')
  # Preserve normal/private/Ultra allocation exactly; these routes do not
  # use the ordinary new-tab intent wrapper.
  p.evaluate('__navFixture.deferred=false');initial=count();p.evaluate("__navFixture.command('newincog')");ready(initial+1)
  check(p.evaluate("cur().mode==='incognito'&&!cur().partition.startsWith('persist:')"),'incognito scope unchanged')
  initial=count();p.evaluate("__navFixture.command('newultra')");ready(initial+1)
  check(p.evaluate("cur().mode==='ultra'&&cur().partition==='persist:ultra-123456789abc'"),'Ultra scope unchanged')
  # At capacity an additional rejected command cannot suppress activation
  # of the last admitted request.
  while count()<23:
   initial=count();p.evaluate("__navFixture.command('newtab')");ready(initial+1)
  chosen=active();i=queue();p.evaluate('__navFixture.deferred=true');p.evaluate("__navFixture.command('newtab')");wait_pending(i+1)
  p.evaluate("__navFixture.command('newtab')");p.wait_for_timeout(30)
  check(queue()==i+1,'extra request at capacity refused before prepare')
  resolve(i);ready(24);check(active()!=chosen,'admitted final tab still activates at capacity')
  check(not errors and not blocked and p.evaluate('__navFixture.history.length===0'),'no page errors, outbound calls or history records')
  browser.close()
srv.shutdown()
if baseline:
 assert failures, 'baseline did not reproduce defect'
 print(f'BASELINE REPRODUCED {len(failures)} failures')
else:
 assert not failures, failures
 print('CANDIDATE PASS all checks')
