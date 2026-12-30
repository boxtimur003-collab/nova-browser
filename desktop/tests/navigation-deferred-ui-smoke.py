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
 window.__navFixture={history,requests,failures,prepareGate:null,emit:(type,props)=>document.querySelector('webview.active')?.fixtureEmit(type,props)};
 window.nova={info:async()=>({startUrl:BASE+'/start.html',version:'qa'}),theme:async()=>true,prepare:async()=>{if(__navFixture.prepareGate)await __navFixture.prepareGate;return true},incogReset:async()=>true,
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

with sync_playwright() as pw:
 for w,h in [(560,540),(1280,800)]:
  browser=pw.chromium.launch(executable_path=os.environ.get('TIMUR_CHROMIUM'),args=['--disable-dev-shm-usage']+(['--no-sandbox','--single-process','--no-zygote'] if os.environ.get('TIMUR_SYNTHETIC_CONTAINER')=='1' else []))
  p=browser.new_page(viewport={'width':w,'height':h});errors=[];blocked=[];p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else (blocked.append(r.request.url),r.abort()));p.add_init_script(mock);p.goto(base+'/index.html');p.wait_for_selector('.tab.active');p.wait_for_function('cur()?.ready===true')
  A='https://deferred-a.test/';B='https://deferred-b.test/';C='https://deferred-wrong.test/';D='https://deferred-cancel.test/';E='https://deferred-close.test/';F='https://deferred-next.test/'
  def go(url):
   p.locator('#addr').fill(url);p.locator('#addr').press('Enter');p.wait_for_timeout(30)
  def guest(expr,args=None):return p.evaluate('(x)=>{const w=document.querySelector("webview.active");return ('+expr+')}',args)
  def emit(url,loading=True,main=True):guest("(w.fixtureState(x.url,x.loading),w.fixtureEmit('did-navigate',{url:x.url,isMainFrame:x.main}))",dict(url=url,loading=loading,main=main))
  def reject(i):guest("w.fixtureControlled[x].reject(new Error(\"Error invoking remote method 'GUEST_VIEW_MANAGER_CALL': Error: ERR_ABORTED (-3) loading '\"+w.fixtureControlled[x].url+\"'\"))",i)
  def resolve(i):guest('w.fixtureControlled[x].resolve()',i);p.wait_for_timeout(20)
  def state():return p.evaluate('({pending:cur().mainPending,failed:cur().failed,url:cur().url,committed:cur().committedUrl,waiting:TimurNavigation.awaitingExplicit(cur()),gen:cur().navGeneration})')
  def pending():assert state()['pending'] and state()['waiting'] and not state()['failed'] and not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  def nohistory(url):assert not p.evaluate('(u)=>__navFixture.history.some(x=>x.url===u)',url)
  go('https://normal.test/');assert state()['committed']=='https://normal.test/'
  # Native observed sequence: old A/B aborted, latest A Promise resolves while
  # native URL remains B after stale B navigation, then actual A commits.
  go(A);go(B);go(A);reject(0);reject(1);emit(B,False);resolve(2);pending();nohistory(A);nohistory(B)
  # A same-URL stale event with B live and raw A failure must not decide A.
  guest("w.fixtureEmit('did-navigate',{url:x,isMainFrame:true})",A);guest("w.fixtureEmit('did-fail-load',{isMainFrame:true,validatedURL:x,errorCode:-105})",A);pending();nohistory(A)
  # Stale/late navigation and stop while the live current main frame is still loading.
  emit(A,True);pending();guest("w.fixtureEmit('did-stop-loading',{})");pending();nohistory(A)
  # Unrelated late commit cannot settle even if the native live target happens to agree.
  guest("(w.fixtureState(x.a,false),w.fixtureEmit('did-navigate',{url:x.b,isMainFrame:true}))",dict(a=A,b=B));pending();nohistory(A)
  # Exact original native guest ID is required, not a replaced webview identity.
  guest("(w.fixtureOverrideId=9999,w.fixtureEmit('did-stop-loading',{}))");pending();nohistory(A);guest("delete w.fixtureOverrideId")
  # Real A now actually stops. Exact previously observed commit and live URL agree.
  guest("(w.fixtureState(x,false),w.fixtureEmit('dom-ready',{}),w.fixtureEmit('did-stop-loading',{}))",A)
  p.wait_for_function("cur().committedUrl==='https://deferred-a.test/'&&!cur().mainPending&&!cur().failed");assert p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')");nohistory(B)
  # Genuine mismatch: no matching commit => fixed post-resolution grace; no false HTTPS.
  go(C);emit(B,False);resolve(3);pending();nohistory(C);p.wait_for_function('()=>cur().failed===true',timeout=6500);assert state()['url']==C;nohistory(C);emit(C,False);assert state()['failed'];nohistory(C)
  # Cancel after early resolve, even after a stop event hid ordinary loading.
  go(D);emit(B,False);resolve(4);guest("w.fixtureEmit('did-stop-loading',{})");pending();assert p.locator('#reload').get_attribute('title')=='Остановить';p.locator('#reload').click();assert not state()['pending'] and not state()['waiting'];emit(D,False);nohistory(D);assert state()['failed'];assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  # New explicit generation invalidates a deferred previous one.
  go(E);emit(B,False);resolve(5);pending();go(F);emit(F,False);resolve(6);assert state()['committed']==F and not state()['pending'];nohistory(E)
  # Close waiting tab, keep original normal tab; later timer/event cannot reopen or record.
  p.locator('#newtab').click();p.wait_for_function('S.tabs.length===2&&cur()?.ready');go(E);emit(B,False);resolve(0);pending();p.evaluate('window.__closedGuest=cur().wv');p.locator('.tab.active .tx').click();p.wait_for_function('S.tabs.length===1');p.evaluate("__closedGuest.fixtureState('https://deferred-close.test/',false);__closedGuest.fixtureEmit('did-navigate',{url:'https://deferred-close.test/',isMainFrame:true})");nohistory(E)
  p.wait_for_timeout(4200);assert state()['committed']==F and not state()['failed'];nohistory(D);nohistory(E)
  # Matching commit before the Promise, while live URL is still old. A raw unrelated start must not advance generation.
  G='https://deferred-early.test/';go(G);g=state()['gen'];guest("(w.fixtureState(x.b,true),w.fixtureEmit('did-navigate',{url:x.g,isMainFrame:true}),w.fixtureEmit('did-start-navigation',{url:x.b,isMainFrame:true}))",dict(b=B,g=G))
  assert state()['gen']==g and state()['pending'] and not state()['waiting'];nohistory(G);assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  resolve(7);pending();guest("(w.fixtureState(x,false),w.fixtureEmit('did-stop-loading',{}))",G);p.wait_for_function("cur().committedUrl==='https://deferred-early.test/'&&!cur().mainPending")
  # A prior same target resolved rather than explicitly aborted. Current Promise and same live URL cannot prove which A.
  H='https://deferred-same.test/';I='https://deferred-intermediate.test/';go(H);go(I);go(H);reject(9);emit(H,False);resolve(10);pending();nohistory(H);resolve(8);pending();nohistory(H)
  p.wait_for_function('()=>cur().failed===true',timeout=6500);nohistory(H);assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  # Retry of the same target cannot erase evidence of the original unverified success.
  guest("w.fixtureState(x,false)",G);assert p.locator('#error-retry').inner_text()=='Повторить в новой вкладке';go(H);emit(H,False);resolve(11);pending();nohistory(H);p.wait_for_function('()=>cur().failed===true',timeout=6500)
  # True redirect: independent redirect + commit evidence, own Promise, final native target.
  R='https://deferred-redirect-request.test/';Q='https://deferred-redirect-result.test/';go(R);guest("(w.fixtureEmit('did-redirect-navigation',{url:x,isMainFrame:true}),w.fixtureEmit('did-navigate',{url:x,isMainFrame:true}))",Q);resolve(12);pending();nohistory(R);guest("(w.fixtureState(x,false),w.fixtureEmit('did-stop-loading',{}))",Q);p.wait_for_function("cur().committedUrl==='https://deferred-redirect-result.test/'&&!cur().mainPending")
  # Immediate-looking Promise success cannot bypass the original guest identity check.
  J='https://deferred-immediate-identity.test/';go(J);emit(J,False);guest("w.fixtureOverrideId=9999");resolve(13);pending();nohistory(J);guest("(delete w.fixtureOverrideId,w.fixtureEmit('did-stop-loading',{}))");p.wait_for_function("cur().committedUrl==='https://deferred-immediate-identity.test/'&&!cur().mainPending")
  # Stop while prior Promise is unresolved, then same target retry: stale A cannot authorize.
  K='https://deferred-stop-retry.test/';go(K);g=state()['gen']
  guest("(cmd('back'),cmd('forward'),cmd('reload'),w.fixtureCommands)");assert state()['gen']==g;assert guest("w.fixtureCommands.length")==0
  p.locator('#reload').click();assert state()['failed'];go(K);emit(K,False);resolve(15);pending();nohistory(K)
  resolve(14);pending();nohistory(K);p.wait_for_function('()=>cur().failed===true',timeout=6500)
  # A separate raw cancellation: old guest URL differs, raw events remain quarantined.
  p.locator('#newtab').click();p.wait_for_function('S.tabs.length===2&&cur()?.ready&&!cur()?.mainPending')
  L='https://raw-pending.test/';guest("(w.fixtureState(x,true),w.fixtureEmit('did-start-navigation',{url:x,isMainFrame:true}),w.fixtureEmit('did-start-loading'))",L)
  guest("(w.fixtureState(x,true),w.fixtureEmit('did-navigate',{url:x,isMainFrame:true}))",L);assert state()['pending'];nohistory(L)
  p.locator('#reload').click();assert state()['failed'];emit(L,False);nohistory(L);assert state()['failed'];assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  # A verified normal page becomes unverified if idle live address changes without a start.
  p.locator('#newtab').click();p.wait_for_function('S.tabs.length===3&&cur()?.ready&&!cur()?.mainPending');go('https://stable-candidate.test/')
  assert p.evaluate('canBookmark(cur())') and p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  M='https://unmatched-idle.test/';guest("w.fixtureState(x,false)",M)
  assert not p.evaluate('canBookmark(cur())');p.evaluate('updateSiteState(cur())');assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  guest("w.fixtureEmit('did-stop-loading',{})");assert state()['failed'];nohistory(M)
  emit(M,False);assert state()['failed'];nohistory(M)
  # Replaced native guest with same apparent address also removes safe/bookmark immediately.
  p.locator('#newtab').click();p.wait_for_function('S.tabs.length===4&&cur()?.ready&&!cur()?.mainPending');go('https://identity-candidate.test/')
  assert p.evaluate('canBookmark(cur())');guest("w.fixtureOverrideId=9999")
  assert not p.evaluate('canBookmark(cur())');p.evaluate('updateSiteState(cur())');assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  guest("w.fixtureEmit('did-stop-loading',{})");assert state()['failed'];assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
  # Real renderer proof of genuine mock terminal failure: same URL retry
  # must observe a fresh loading transition; safe Back checks exact previous entry.
  p.locator('#newtab').click();p.wait_for_function('S.tabs.length===5&&cur()?.ready&&!cur()?.mainPending')
  P='https://terminal-prior.test/';O='https://offline.test/';go(P);go(O);p.wait_for_function('cur()?.failed===true&&!!cur()?.provenFailure')
  assert not p.evaluate('canBookmark(cur())');assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')");nohistory(O)
  p.evaluate("(u)=>__navFixture.failures.delete(u)",O);p.locator('#error-retry').click();p.wait_for_function("cur()?.committedUrl==='https://offline.test/'&&!cur()?.mainPending&&!cur()?.failed")
  # Different error target whose immediate native history entry is P.
  go(P);F2='https://offline-second.test/';p.evaluate("(u)=>__navFixture.failures.add(u)",F2);go(F2);p.wait_for_function('cur()?.failed===true&&!!cur()?.provenFailure')
  assert not p.locator('#error-back').is_disabled();p.locator('#error-back').click();p.wait_for_function("cur()?.committedUrl==='https://terminal-prior.test/'&&!cur()?.mainPending&&!cur()?.failed");nohistory(F2)
  # Actual pinned Electron stop semantics modeled: -2 is a generic failure,
  # old receipt is not released. Explicit fresh retry retains mode+partition+env.
  for scope in ('normal','incognito','ultra'):
   p.evaluate("(mode)=>openTab({mode})",scope);p.wait_for_function("(mode)=>cur()?.mode===mode&&cur()?.ready&&!cur()?.mainPending",arg=scope)
   U='https://deferred-stop-generic-'+scope+'.test/';go(U)
   old=p.evaluate('({id:cur().id,guest:cur().wcId,partition:cur().partition,env:cur().env?.id||null,mode:cur().mode})')
   p.locator('#reload').click();assert state()['failed'];nohistory(U)
   guest("w.fixtureControlled[0].reject(new Error(\"Error invoking remote method 'GUEST_VIEW_MANAGER_CALL': Error: ERR_FAILED (-2) loading '\"+x+\"'\"))",U)
   p.wait_for_function("cur()?.retiredExplicit?.some(r=>r.status==='failed')")
   assert p.locator('#error-retry').inner_text()=='Повторить в новой вкладке'
   before=p.evaluate('S.tabs.length');p.evaluate("cmd('reload')");assert p.evaluate('S.tabs.length')==before
   assert not p.evaluate('canBookmark(cur())');assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')")
   p.locator('#error-retry').click();p.wait_for_function("(x)=>cur()?.id!==x.id&&cur()?.committedUrl===x.u&&!cur()?.mainPending&&!cur()?.failed",arg=dict(id=old['id'],u=U))
   fresh=p.evaluate('({id:cur().id,guest:cur().wcId,partition:cur().partition,env:cur().env?.id||null,mode:cur().mode})')
   assert fresh['guest']!=old['guest'] and fresh['partition']==old['partition'] and fresh['mode']==scope and fresh['env']==old['env']
   assert p.evaluate("(x)=>{const t=S.tabs.find(t=>t.id===x.id);return t?.failed&&!TimurNavigation.rawAllowed(t)&&!canBookmark(t)&&t.retiredExplicit.some(r=>r.status==='failed')}",old)
   if scope!='normal':nohistory(U)
  # A delayed permission/session prepare must not create a fresh tab after
  # switching away and back (same current guest but new context epoch).
  p.evaluate("openTab({mode:'normal'})");p.wait_for_function("cur()?.mode==='normal'&&cur()?.ready&&!cur()?.mainPending")
  V='https://deferred-stop-stale-context.test/';go(V);p.locator('#reload').click();assert state()['failed']
  guest("w.fixtureControlled[0].reject(new Error(\"Error invoking remote method 'GUEST_VIEW_MANAGER_CALL': Error: ERR_FAILED (-2) loading '\"+x+\"'\"))",V)
  p.wait_for_function("cur()?.retiredExplicit?.some(r=>r.status==='failed')")
  p.evaluate("window.__gateResolve=null;__navFixture.prepareGate=new Promise(r=>window.__gateResolve=r);true")
  old_tab=p.evaluate('cur().id');prior_count=p.evaluate('S.tabs.length')
  p.locator('#error-retry').click();p.wait_for_function('cur()?.retryOpening===true')
  p.evaluate("(id)=>{activate(S.tabs.find(t=>t.id!==id).id);activate(id);__navFixture.prepareGate=null;window.__gateResolve()}",old_tab)
  p.wait_for_function('!cur()?.retryOpening');assert p.evaluate('S.tabs.length')==prior_count;assert state()['failed'];nohistory(V)
  # A focus or visibility round-trip must invalidate this same delayed user
  # gesture even after the document is visible/focused again at completion.
  for event_kind in ('focus','visibility'):
   p.evaluate("window.__gateResolve=null;__navFixture.prepareGate=new Promise(r=>window.__gateResolve=r);true")
   p.locator('#error-retry').click();p.wait_for_function('cur()?.retryOpening===true')
   if event_kind=='focus':
    p.evaluate("Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false});window.dispatchEvent(new Event('blur'));delete document.hasFocus;window.dispatchEvent(new Event('focus'));true")
   else:
    p.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));true")
   assert p.evaluate("document.hasFocus()&&!document.hidden&&cur().id===S.active")
   p.evaluate("__navFixture.prepareGate=null;window.__gateResolve();true")
   p.wait_for_function('!cur()?.retryOpening');assert p.evaluate('S.tabs.length')==prior_count
   assert state()['failed'] and p.evaluate('cur().id')==old_tab
   assert p.locator('#error-retry').inner_text()=='Повторить в новой вкладке'
   assert not p.locator('#siteinfo').evaluate("el=>el.classList.contains('safe')");assert not p.evaluate('canBookmark(cur())');nohistory(V)
  assert not errors,errors;assert not blocked,blocked
  print(f'PASS {w}x{h}: synthetic A/B/A, early and late events, current/obsolete Promise, same-A refusal, wrong guest, verified redirect/retry, cancel/replace/close, no false safe/history/external traffic')
  browser.close()
srv.shutdown()
