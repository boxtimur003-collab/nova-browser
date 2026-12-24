import os, threading, functools, json, pathlib
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]/'renderer'
OUT=pathlib.Path(os.environ.get('TIMUR_SMOKE_OUTPUT',str(ROOT.parents[1]/'qa-screenshots')));OUT.mkdir(parents=True,exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
 def do_GET(self):
  if self.path.startswith('/qa-page'):
   b=b'<!doctype html><meta charset="utf-8"><title>Demo site (synthetic)</title><style>body{font-family:system-ui;margin:60px;background:#fff;color:#243148}main{max-width:620px;margin:auto}h1{font-size:36px}p{line-height:1.55}</style><main><h1>Local synthetic test page</h1><p>No external website, network account, authentication, cookies or password data.</p><p>TimurBrowser browser chrome verification.</p></main>'
   self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(b);return
  super().do_GET()
srv=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(ROOT)));threading.Thread(target=srv.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{srv.server_port}'
mock=r'''
(() => {
 let nextId=0; const envs=[],history=[],listeners={};
 window.nova={
   info:async()=>({startUrl:BASE+'/start.html',version:'0.1.0-local'}),
   theme:async()=>true, prepare:async()=>true, incogReset:async()=>true,
   envs:{list:async()=>envs.slice(),create:async()=>{const x={id:'123456789abc',name:'Среда '+(envs.length+1),color:'#7C5CFF'};envs.push(x);return x},touch:async()=>true,rename:async()=>true,remove:async()=>true},
   history:{add:async(url,title)=>{history.unshift({url,title});return true},list:async(q)=>history.filter(x=>!q||x.url.includes(q)).slice(0,20),clear:async()=>{history.length=0;return true}},
   vault:{status:async()=>({available:true,unlocked:false,hasPin:true}),list:async()=>[],lock:async()=>true,unlock:async()=>false},
   on:(event,fn)=>{listeners[event]=fn;},
 };
 window.__fakeDownload=()=>listeners.download?.({id:1,name:'synthetic-report.pdf',received:384,total:1024,state:'progressing'});
 const old=document.createElement.bind(document);
 document.createElement=function(tag,...rest){
  const node=old(tag,...rest);
  if(tag.toLowerCase()!=='webview')return node;
  const frame=old('iframe');frame.style.cssText='width:100%;height:100%;border:0;display:block;';node.append(frame);
  const ownId=++nextId,stack=[];let idx=-1,url='';
  const emit=(type,props={})=>{const e=new Event(type);Object.assign(e,props);node.dispatchEvent(e)};
  function nav(u,add=true){if(add){stack.splice(idx+1);stack.push(u);idx=stack.length-1;}url=u;
   frame.src=u.startsWith(BASE+'/start.html')?u:BASE+'/qa-page';
   queueMicrotask(()=>{emit('did-start-loading');emit('dom-ready');emit('did-navigate',{url:u,isMainFrame:true});emit('page-title-updated',{title:u.startsWith(BASE+'/start.html')?'Новая вкладка':'Демонстрационная страница'});emit('did-stop-loading');});
  }
  const set=node.setAttribute.bind(node);node.setAttribute=(k,v)=>{set(k,v);if(k==='src')nav(v);};
  node.loadURL=async u=>nav(u);node.getWebContentsId=()=>ownId;node.canGoBack=()=>idx>0;node.canGoForward=()=>idx<stack.length-1;node.goBack=()=>nav(stack[--idx],false);node.goForward=()=>nav(stack[++idx],false);node.reload=()=>nav(url,false);node.stop=()=>emit('did-stop-loading');node.openDevTools=()=>{};node.focus=()=>{};
  return node;
 };
})();
'''.replace('BASE',json.dumps(base))
with sync_playwright() as pw:
 for width,height,name in [(1280,800,'desktop'),(600,720,'narrow')]:
  browser=pw.chromium.launch(executable_path=os.environ.get('TIMUR_CHROMIUM'),args=['--disable-dev-shm-usage']+(['--no-sandbox','--single-process','--no-zygote'] if os.environ.get('TIMUR_SYNTHETIC_CONTAINER')=='1' else []))
  page=browser.new_page(viewport={'width':width,'height':height})
  errors=[];blocked=[]
  page.on('pageerror',lambda err:errors.append(str(err)))
  page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else (blocked.append(route.request.url),route.abort()))
  page.add_init_script(mock)
  page.goto(base+'/index.html');page.wait_for_selector('.tab.active');page.wait_for_timeout(450)
  assert page.locator('#tabs .tab').count()==1
  assert page.locator('#tabs .tab.active').get_attribute('aria-selected')=='true'
  assert page.locator('#addr').bounding_box()['width']>80
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  page.screenshot(path=str(OUT/f'timurbrowser-{name}-home.png'))
  page.locator('#mainmenu').click();page.wait_for_selector('.menu');assert page.get_by_role('menuitem',name='Настройки').is_visible()
  page.screenshot(path=str(OUT/f'timurbrowser-{name}-menu.png'))
  page.get_by_role('menuitem',name='Настройки').click();page.wait_for_selector('#theme');page.select_option('#theme','light');page.wait_for_timeout(300)
  assert page.locator('html').get_attribute('data-theme')=='light'
  page.screenshot(path=str(OUT/f'timurbrowser-{name}-settings-light.png'))
  page.get_by_label('Закрыть панель').click();assert not page.locator('#panel').is_visible()
  page.locator('#mainmenu').click();page.get_by_role('menuitem',name='Инкогнито',exact=True).click();page.wait_for_timeout(200)
  assert page.locator('#badge').inner_text()=='Инкогнито'
  assert page.locator('.tab').count()==2
  page.locator('#addr').fill('https://example.test/');page.locator('#addr').press('Enter');page.wait_for_timeout(250)
  assert page.locator('#siteinfo').get_attribute('title').startswith('HTTPS')
  page.locator('#siteinfo').click();assert page.get_by_text('https://example.test',exact=False).count()>0
  page.get_by_role('button',name='Закрыть',exact=True).click()
  page.locator('#addr').fill('http://example.test/');page.locator('#addr').press('Enter');page.wait_for_timeout(200)
  assert page.locator('#siteinfo').get_attribute('title').startswith('HTTP —')
  page.locator('#downloadbtn').click();page.evaluate('window.__fakeDownload()');page.wait_for_selector('#dl .row');assert '38%' in page.locator('#dl').inner_text()
  page.screenshot(path=str(OUT/f'timurbrowser-{name}-downloads.png'))
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  assert not errors,errors
  assert not blocked,blocked
  print(f'PASS {name} {width}x{height}: home, menu, settings/theme, tab modes, HTTPS/HTTP, download progress, no errors/network')
  browser.close()
srv.shutdown()
