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
 let id=0;const history=[],envs=[],listeners={},requests=[];let rapidA=0;let active=null,blockedZoom=false;const zooms=new Map(),zoomCalls=[];const failures=new Set(['https://offline.test/']);
 window.__navFixture={history,requests,failures,zooms,zoomCalls,blockZoom:v=>blockedZoom=v,cmd:v=>listeners.cmd(v),emit:(type,props)=>document.querySelector('webview.active')?.fixtureEmit(type,props)};
 window.nova={info:async()=>({startUrl:BASE+'/start.html',version:'qa'}),theme:async()=>true,prepare:async()=>true,incogReset:async()=>true,
 activeGuest:async(id)=>{active=id;return true;},zoomGuest:async(id,action)=>{if(blockedZoom||id!==active||!zooms.has(id))return null;const levels=[50,67,80,90,100,110,125,150,175,200],current=zooms.get(id);const target=action==='get'?current:action==='reset'?100:action==='in'?(levels.find(x=>x>current)??200):([...levels].reverse().find(x=>x<current)??50);zoomCalls.push({id,action,target});zooms.set(id,target);return target;},
 envs:{list:async()=>envs,create:async()=>{const e={id:'123456789abc',name:'Ultra fixture',color:'#7C5CFF'};envs.push(e);return e;},touch:async()=>true},
 history:{add:async(url,title)=>{history.push({url,title});return true},list:async(q)=>history.filter(x=>!q||x.url.includes(q)||x.title.includes(q)).slice().reverse(),clear:async()=>{history.length=0;return true}},vault:{status:async()=>({available:false}),lock:async()=>true},on:(event,fn)=>listeners[event]=fn};
 const old=document.createElement.bind(document);
 document.createElement=function(tag,...rest){const node=old(tag,...rest);if(tag.toLowerCase()!=='webview')return node;
 const own=++id,stack=[];zooms.set(own,100);let index=-1;
 const emit=(type,props={})=>{const e=new Event(type);Object.assign(e,props);node.dispatchEvent(e)};node.fixtureEmit=emit;
 function nav(url,add=true){requests.push(url);const trial=url==='https://rapid-a.test/'?++rapidA:0;return new Promise((resolve,reject)=>queueMicrotask(()=>{
  emit('did-start-navigation',{url,isMainFrame:true,isInPlace:false});emit('did-start-loading');emit('dom-ready');
  const complete=()=>{
   if(failures.has(url)||trial===1){emit('page-title-updated',{title:'ERROR_TITLE_MUST_NOT_ENTER_HISTORY'});emit('did-fail-load',{isMainFrame:true,validatedURL:url,errorCode:-105,errorDescription:'RAW_NETWORK_DETAIL_DO_NOT_SHOW'});emit('did-stop-loading');reject({errno:-105});return;}
   if(add){stack.splice(index+1);stack.push(url);index=stack.length-1;}
   emit('did-navigate',{url,isMainFrame:true});emit('page-title-updated',{title:url.startsWith(BASE+'/start.html')?'Новая вкладка':'Synthetic page'});emit('did-stop-loading');resolve();
  };
  if(trial)setTimeout(complete,trial===1?260:460);else complete();
 }));}
 const set=node.setAttribute.bind(node);node.setAttribute=(k,v)=>{set(k,v);if(k==='src')nav(v).catch(()=>{});};
 node.loadURL=u=>nav(u);node.getURL=()=>stack[index];node.getTitle=()=> 'Synthetic page';node.getWebContentsId=()=>own;node.canGoBack=()=>index>0;node.canGoForward=()=>index<stack.length-1;
 node.goBack=()=>nav(stack[--index],false).catch(()=>{});node.goForward=()=>nav(stack[++index],false).catch(()=>{});node.reload=()=>nav(stack[index],false).catch(()=>{});node.stop=()=>emit('did-stop-loading');node.openDevTools=()=>{};node.tabIndex=-1;node.focus=()=>HTMLElement.prototype.focus.call(node);return node;};
})();
'''.replace('BASE',json.dumps(base))



# Synthetic Chromium app chrome, not packaged Electron or user browsing data.
import sys
baseline='--baseline' in sys.argv
failures=[]
with sync_playwright() as pw:
 for w,h in [(390,740),(768,720),(1280,800)]:
  browser=pw.chromium.launch(executable_path=os.environ.get('TIMUR_CHROMIUM'),args=['--disable-dev-shm-usage']+(['--no-sandbox','--single-process','--no-zygote'] if os.environ.get('TIMUR_SYNTHETIC_CONTAINER')=='1' else []))
  p=browser.new_page(viewport={'width':w,'height':h});errors=[];blocked=[]
  p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else (blocked.append(r.request.url),r.abort()));p.add_init_script(mock);p.goto(base+'/index.html');p.wait_for_selector('.tab.active')
  def check(ok,label):
   print(('PASS' if ok else 'FAIL')+f' {w} {label}',flush=True)
   if not ok:failures.append((w,label))
  def focus(): return p.evaluate("document.activeElement?.outerHTML.slice(0,100)")
  def active():return p.locator('.tab.active').get_attribute('data-id')
  def count():return p.locator('#tabs .tab').count()
  def tab(id):return p.locator(f'#tabs [data-id="{id}"]')
  def focused_active():return p.locator('.tab.active').evaluate('e=>document.activeElement===e')
  def openone():
   n=count();p.evaluate("__navFixture.cmd('newtab')");p.wait_for_function('n=>S.tabs.length===n&&cur()?.ready===true',arg=n+1);return active()
  first=active();second=openone();third=openone()
  tab(second).click();tab(second).focus();p.keyboard.press('Delete')
  check(count()==2 and active()==third,'Delete closes selected middle tab and chooses right neighbor')
  check(focused_active(),'Delete keeps keyboard focus on selected neighbor')
  p.keyboard.press('ArrowLeft')
  check(active()==first,'ArrowLeft immediately after Delete selects previous tab')
  tab(third).click();tab(third).locator('.tx').focus();p.keyboard.press('Enter')
  check(count()==1 and active()==first,'Keyboard close button chooses left neighbor')
  check(focused_active(),'Keyboard close button restores focus to selected tab')
  second=openone();third=openone()
  tab(third).focus();p.evaluate("__navFixture.cmd('close')")
  check(count()==2 and active()==second,'Native close command closes selected tab')
  check(focused_active(),'Native close from tab strip preserves tab strip focus')
  third=openone();p.locator('#addr').fill('unsent example')
  p.evaluate("closeTab("+first+")")
  check(p.locator('#addr').evaluate('e=>document.activeElement===e') and p.locator('#addr').input_value()=='unsent example','Background tab closure does not disturb address typing')
  check(p.evaluate("S.tabs.every(t=>t.mode==='normal'&&t.partition==='persist:nova-main')"),'ordinary scope unchanged')
  check(not errors and not blocked and p.evaluate('__navFixture.history.length===0'),'no outbound traffic, history records or page errors')
  browser.close()
srv.shutdown()
if baseline:
 assert failures, 'baseline did not reproduce defect'
 print(f'BASELINE REPRODUCED {len(failures)} failures')
else:
 assert not failures,failures
 print('CANDIDATE PASS all checks')
