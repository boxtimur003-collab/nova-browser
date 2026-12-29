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


# This fixture uses actual browser chrome DOM with a synthetic guest + IPC.
# It is not proof of packaged Electron accelerators/native guest focus or OS zoom.
OUT=pathlib.Path(os.environ['TIMUR_KEYBOARD_SCREENSHOTS']) if os.environ.get('TIMUR_KEYBOARD_SCREENSHOTS') else None
if OUT:OUT.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
 for w,h,name,scheme,reduce,dpr in [(600,720,'narrow-dark','dark','reduce',1),(600,720,'narrow-light','light','no-preference',1),(300,360,'reflow-200','light','reduce',2)]:
  browser=pw.chromium.launch(executable_path=os.environ.get('TIMUR_CHROMIUM'),args=['--disable-dev-shm-usage']+(['--no-sandbox','--single-process','--no-zygote'] if os.environ.get('TIMUR_SYNTHETIC_CONTAINER')=='1' else []))
  p=browser.new_page(viewport={'width':w,'height':h},device_scale_factor=dpr,color_scheme=scheme,reduced_motion=reduce)
  errors=[];blocked=[];p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else (blocked.append(r.request.url),r.abort()));p.add_init_script(mock)
  p.add_init_script("if(location.pathname==='/index.html'){localStorage.setItem('nova.cfg',JSON.stringify({theme:'"+scheme+"',engine:'google',ultraNewEnv:false,unchanged:'retain'}));}")
  p.goto(base+'/index.html');p.wait_for_selector('.tab.active');p.wait_for_timeout(100)
  def has_focus(selector):
   return p.locator(selector).evaluate('e=>document.activeElement===e')
  def active_id():return p.locator('.tab.active').get_attribute('data-id')
  def cmd(c):p.evaluate('(x)=>__navFixture.cmd(x)',c)
  def go(url):
   cmd('addr');assert has_focus('#addr')
   p.keyboard.type(url);p.keyboard.press('Enter');p.wait_for_timeout(100)
  def keyboard_menu(label):
   p.locator('#mainmenu').focus();p.keyboard.press('Enter');p.wait_for_selector('.menu')
   p.keyboard.press('Home')
   for _ in range(25):
    if p.evaluate('document.activeElement.textContent.trim()')==label:break
    p.keyboard.press('ArrowDown')
   else:raise AssertionError('Menu item not reachable: '+label)
   p.keyboard.press('Enter');p.wait_for_selector('#panel-heading')
  go('https://ordinary.test/one');first=active_id()
  cmd('newtab');p.wait_for_timeout(100);go('https://ordinary.test/two');second=active_id();assert first!=second
  # The main harness separately verifies accepted native guest key routing.
  # Here drive the actual trusted renderer cmd subscriber, not a native key.
  p.locator('webview.active').evaluate('e=>e.focus()');assert has_focus('webview.active')
  cmd('addr');assert has_focus('#addr')
  assert p.evaluate("()=>document.activeElement.selectionStart===0&&document.activeElement.selectionEnd===document.activeElement.value.length")
  p.keyboard.type('unsent private fixture');cmd('prev');assert active_id()==first and has_focus('.tab.active')
  assert p.locator('#addr').input_value()=='https://ordinary.test/one'
  cmd('next');assert active_id()==second and has_focus('.tab.active')
  assert p.locator('#addr').input_value()=='https://ordinary.test/two'
  # The Find state and address Escape return to the last usable surface.
  p.locator('webview.active').evaluate('e=>e.focus()');cmd('find');assert has_focus('#find-input')
  p.keyboard.press('Escape');assert not p.locator('#find-panel').is_visible() and has_focus('webview.active')
  cmd('addr');p.keyboard.type('not sent');p.keyboard.press('Escape');assert has_focus('webview.active')
  assert p.locator('#addr').input_value()=='https://ordinary.test/two'
  # A native accelerator must not leave the popup covering newly focused controls.
  p.locator('#mainmenu').focus();p.keyboard.press('Enter');assert p.locator('.menu').is_visible()
  cmd('addr');assert not p.locator('.menu').is_visible() and has_focus('#addr')
  assert p.locator('#mainmenu').get_attribute('aria-expanded')=='false'
  # Guest zoom is independent from chrome: advance to 200% in mocked native API.
  for _ in range(5):cmd('zoomin');p.wait_for_timeout(55)
  p.locator('#mainmenu').focus();p.keyboard.press('Enter')
  p.wait_for_function("document.querySelector('.zoom-reset')?.textContent==='200%'")
  assert p.locator('.zoom-reset').is_visible()
  p.keyboard.press('End');assert p.evaluate('document.activeElement.textContent.trim()')=='Горячие клавиши'
  p.keyboard.press('Enter');p.wait_for_function("document.querySelector('#panel-heading')?.textContent==='Горячие клавиши'")
  assert has_focus('.panel-close') and p.get_by_role('region',name='Горячие клавиши').is_visible()
  assert p.locator('#panel .shortcut-row').count()==22
  assert p.locator('.shortcut-row').filter(has_text='Добавить обычную закладку').inner_text().endswith('Ctrl + D')
  assert p.locator('#panel').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
  for row in p.locator('.shortcut-row').all():assert row.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
  if OUT:p.screenshot(path=str(OUT/f'shortcuts-{name}.png'))
  p.keyboard.press('Escape');assert has_focus('#mainmenu') and not p.locator('#panel').is_visible()
  keyboard_menu('Настройки');assert has_focus('.panel-close')
  assert p.get_by_role('region',name='Настройки').is_visible() and p.locator('#theme-grid input').count()==11
  p.keyboard.press('Tab');assert p.evaluate("document.activeElement.classList.contains('theme-radio')")
  before=p.locator('.theme-radio:checked').input_value();p.keyboard.press('ArrowRight')
  assert p.locator('.theme-radio:checked').input_value()!=before
  assert p.locator('.theme-card:has(input:checked)').evaluate("e=>getComputedStyle(e).outlineStyle!=='none'")
  if OUT:p.screenshot(path=str(OUT/f'settings-keyboard-{name}.png'))
  p.keyboard.press('Tab');assert has_focus('#se');p.keyboard.press('ArrowDown')
  assert p.locator('#se').input_value()!='google'
  p.keyboard.press('Tab');assert has_focus('#une');p.keyboard.press('Space');assert p.locator('#une').is_checked()
  assert p.evaluate("JSON.parse(localStorage.getItem('nova.cfg')).unchanged==='retain'")
  p.keyboard.press('Escape');assert has_focus('#mainmenu')
  # History search gets focus without pointer actions. Native button rows accept Space/Enter.
  keyboard_menu('История');assert has_focus('#hq')
  p.keyboard.type('ordinary.test/one');p.wait_for_selector('#hl button.row')
  p.keyboard.press('Tab');assert p.evaluate("document.activeElement.matches('#hl button.row')")
  if OUT:p.screenshot(path=str(OUT/f'history-keyboard-{name}.png'))
  p.keyboard.press('Escape');assert has_focus('#mainmenu') and not p.locator('#panel').is_visible()
  keyboard_menu('История');p.keyboard.type('ordinary.test/one');p.wait_for_selector('#hl button.row');p.keyboard.press('Tab');p.keyboard.press('Space');p.wait_for_timeout(120)
  assert not p.locator('#panel').is_visible() and p.locator('#addr').input_value()=='https://ordinary.test/one'
  # Async vault metadata must not restore focus or overwrite a newer panel after Escape.
  p.evaluate("()=>{nova.vault.status=()=>new Promise(resolve=>setTimeout(()=>resolve({available:true,unlocked:false,hasPin:true}),350))}")
  p.locator('#mainmenu').focus();p.keyboard.press('Enter');p.get_by_role('menuitem',name='Сохранённые пароли',exact=True).focus();p.keyboard.press('Enter')
  p.wait_for_selector('#panel [role=status]');p.keyboard.press('Escape');assert has_focus('#mainmenu')
  keyboard_menu('Настройки');assert has_focus('.panel-close');p.keyboard.press('Tab');assert p.evaluate("document.activeElement.classList.contains('theme-radio')")
  p.wait_for_timeout(450);assert p.locator('#panel-heading').inner_text()=='Настройки' and p.evaluate("document.activeElement.classList.contains('theme-radio')")
  assert not p.locator('#panel #vb').count();p.keyboard.press('Escape');assert has_focus('#mainmenu')
  # Modal consumes native commands until user closes it.
  p.locator('#siteinfo').focus();p.keyboard.press('Enter');assert p.locator('.modal').is_visible()
  old=active_id();cmd('next');cmd('addr');assert p.locator('.modal').is_visible() and active_id()==old and not has_focus('#addr')
  p.keyboard.press('Escape');assert has_focus('#siteinfo')
  # Confirm private history isn't added, and 200% guest zoom retained for the same tab.
  p.evaluate("window.__navFixture.cmd('newincog')");p.wait_for_timeout(100);go('https://private.test/no-history')
  assert not p.evaluate("__navFixture.history.some(x=>x.url.includes('private.test'))")
  cmd('prev');assert active_id()==second
  p.locator('#mainmenu').focus();p.keyboard.press('Enter');p.wait_for_function("document.querySelector('.zoom-reset')?.textContent==='200%'");p.keyboard.press('Escape')
  # Reduced-motion chrome has no spinner animation; ordinary palette allows existing motion.
  p.evaluate("__navFixture.emit('did-start-loading',{})")
  assert p.locator('.tab.active .spin').is_visible()
  animation=p.locator('.tab.active .spin').evaluate('e=>getComputedStyle(e).animationName')
  assert (animation=='none')==(reduce=='reduce')
  p.evaluate("__navFixture.emit('did-stop-loading',{})")
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors,errors;assert not blocked,blocked
  print(f'PASS {name} {w}x{h}@{dpr}: keyboard-only popup/help/settings/history, focus return/modal, guest cmd simulation, guest zoom200% mock, reduced-motion={reduce}, no external traffic')
  browser.close()
srv.shutdown()
