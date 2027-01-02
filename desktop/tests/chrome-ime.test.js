'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../renderer/app.js'),'utf8');
function slice(from,to){
 const i=source.indexOf(from),j=source.indexOf(to,i);assert(i>=0&&j>i,'renderer handler not found');return source.slice(i,j);
}
function fixture(panel,{danger=false}={}){
 const calls=[],input={},m={},target=input;let stopped=false;
 const S={panel:['tabsearch','history'].includes(panel)?panel:null};
 const F={open:panel==='find'};
 const document={activeElement:input,addEventListener(key,fn){assert.equal(key,'keydown');this.handler=fn;}};
 const closePanel=()=>calls.push('closePanel'),closeFind=()=>calls.push('closeFind');
 const ctx=vm.createContext({document,S,F,activeModal:panel==='modal'?{}:null,
  $:sel=>sel==='#find-input'?input:{classList:{contains:()=>panel==='modal'}},
  m,inputs:[input],danger,close:()=>calls.push('closeModal'),k:{click:()=>calls.push('confirm')},
  cancel:true,c:{focus:()=>calls.push('focusCancel')},input,results:['first'],choose:x=>calls.push(['choose',x]),
  stepFind:x=>calls.push(['find',x]),closePanel,closeFind,shortcutZoom:x=>calls.push(['zoom',x]),
  addBookmark:()=>calls.push('bookmark'),reopenClosed:()=>calls.push('reopen'),openFind:()=>calls.push('openFind')});
 vm.runInContext(slice("  document.addEventListener('keydown',e=>{","  $('#newtab').onclick ="),ctx);
 if(panel==='modal')vm.runInContext(slice('    m.onkeydown = (e) => {','    // Never prime an irreversible action'),ctx);
 if(panel==='tabsearch')vm.runInContext(slice("  input.onkeydown=e=>{","  refreshTabSearch();"),ctx);
 if(panel==='find')vm.runInContext(slice("  $('#find-input').onkeydown=","  $('#error-retry').onclick="),ctx);
 return function key(key,extra={}){
  calls.length=0;stopped=false;
  const event={key,target,isComposing:false,keyCode:0,preventDefault:()=>calls.push('prevent'),stopPropagation:()=>{calls.push('stop');stopped=true;},...extra};
  if(panel==='modal')m.onkeydown(event);else if(panel==='tabsearch'||panel==='find')input.onkeydown(event);
  if(!stopped)document.handler(event);
  return [...calls];
 };
}
for(const panel of ['modal','tabsearch','find','history']){
 for(const [name,flag] of [['composition',{isComposing:true}],['legacy 229',{keyCode:229}]]){
  for(const keyName of ['Enter','Escape']){
   test(panel+' '+name+' '+keyName+' does not submit, select or close',()=>{
    const calls=fixture(panel)(keyName,flag);
    assert.ok(calls.every(call=>call==='stop'),JSON.stringify(calls));
   });
  }
 }
}
test('ordinary modal Enter confirms, Escape cancels, destructive dialog still not primed',()=>{
 const key=fixture('modal');
 assert.deepEqual(key('Enter'),['prevent','confirm']);
 assert.deepEqual(key('Escape'),['prevent','closeModal']);
 assert.deepEqual(fixture('modal',{danger:true})('Enter'),[]);
});
test('ordinary tab search Enter selects and Escape closes, normal find keys still work',()=>{
 const tabs=fixture('tabsearch');assert.deepEqual(tabs('Enter'),['prevent',['choose','first']]);
 assert.deepEqual(tabs('Escape'),['prevent','closePanel']);
 const find=fixture('find');
 assert.deepEqual(find('Enter'),['prevent','stop',['find','next']]);
 assert.deepEqual(find('Enter',{shiftKey:true}),['prevent','stop',['find','prev']]);
 assert.deepEqual(find('Escape'),['prevent','closeFind']);
 assert.deepEqual(fixture('history')('Escape'),['prevent','closePanel']);
});
