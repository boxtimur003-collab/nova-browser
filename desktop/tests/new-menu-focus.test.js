'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const src=fs.readFileSync(path.join(__dirname,'../renderer/app.js'),'utf8').replace(/\r\n/g,'\n');
const html=fs.readFileSync(path.join(__dirname,'../renderer/index.html'),'utf8');
function run({full=false,context=false,key='Escape'}={}){
  const document={};
  class Element{
    constructor(id){
      this.id=id;this.children=[];this.style={};this.attrs={};
      this.isConnected=true;this.disabled=false;
      const classes=new Set();
      this.classList={add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)};
    }
    get firstChild(){return this.children[0];}
    set innerHTML(value){for(const c of this.children)c.isConnected=false;this.children=[];this.html=value;}
    appendChild(el){this.children.push(el);}
    setAttribute(k,v){this.attrs[k]=v;}
    getAttribute(k){return this.attrs[k]??null;}
    getBoundingClientRect(){return {bottom:35,left:this.id==='newmenu'?400:360};}
    focus(){document.activeElement=this;}
    closest(){return null;}
    getClientRects(){return [1];}
  }
  const plus=new Element('newtab'),arrow=new Element('newmenu'),overlay=new Element('overlay'),main=new Element('mainmenu'),tab=new Element('active');
  plus.disabled=full;
  const elements={'#newtab':plus,'#newmenu':arrow,'#overlay':overlay,'#mainmenu':main,'#tabs .active':tab};
  document.body=new Element('body');document.documentElement=new Element('html');document.activeElement=document.body;
  document.createElement=id=>new Element(id);document.querySelector=sel=>elements[sel];
  const ctx=vm.createContext({document,innerHeight:720,innerWidth:1000,cur:()=>null,reopenContextEpoch:0,
    openOrdinaryFromChrome:()=>{throw Error('unexpected command');},openTab:()=>{throw Error('unexpected command');},makeZoomRow:()=>{throw Error('unexpected zoom');}});
  function slice(from,to){
    const i=src.indexOf(from),j=src.indexOf(to,i);assert(i>=0&&j>i);
    return src.slice(i,j);
  }
  vm.runInContext([
    slice('const $ =','const rand ='),
    slice('let activeModal=null','function modal('),
    slice('function popupMenu(','function showBar('),
    slice('const newMenu =','function cmd('),
    slice("  $('#newtab').onclick =", "  $('#back').onclick =")
  ].join('\n'),ctx);
  const opener=context?plus:arrow;
  opener.focus();
  // Chrome's keyboard activation of a button invokes onclick; here we invoke
  // the actual installed click handler, not a native keyboard/DOM event.
  if(context)opener.oncontextmenu({preventDefault(){}});
  else opener.onclick();
  const bg=overlay.firstChild,popup=bg.firstChild;
  const expanded={plus:plus.getAttribute('aria-expanded'),arrow:arrow.getAttribute('aria-expanded')};
  assert.equal(document.activeElement,popup.firstChild,'first menu item receives focus');
  const left=popup.style.left;
  let prevented=false;
  bg.onkeydown({key,target:document.activeElement,preventDefault(){prevented=true;}});
  return {expanded,left,active:document.activeElement.id,closed:!overlay.classList.contains('on'),
    plusAfter:plus.getAttribute('aria-expanded'),arrowAfter:arrow.getAttribute('aria-expanded'),prevented};
}
test('real markup declares the menu button separately from the plus button',()=>{
  assert.match(html,/<button\b[^>]*\bid="newmenu"[^>]*\baria-haspopup="menu"/);
  assert.match(html,/<button\b[^>]*\bid="newtab"[^>]*\baria-label="Новая вкладка"/);
});
for(const full of [false,true])test('Escape restores tab-mode arrow (plus disabled='+full+')',()=>{
  assert.deepEqual(run({full}),{expanded:{plus:null,arrow:'true'},left:'400px',active:'newmenu',closed:true,plusAfter:null,arrowAfter:'false',prevented:true});
});
test('Tab closes the menu and restores correct anchor before native tab movement',()=>{
  assert.deepEqual(run({key:'Tab'}),{expanded:{plus:null,arrow:'true'},left:'400px',active:'newmenu',closed:true,plusAfter:null,arrowAfter:'false',prevented:false});
});
test('right-click plus retains its original menu and Escape focus',()=>{
  assert.deepEqual(run({context:true}),{expanded:{plus:'true',arrow:null},left:'360px',active:'newtab',closed:true,plusAfter:'false',arrowAfter:null,prevented:true});
});
