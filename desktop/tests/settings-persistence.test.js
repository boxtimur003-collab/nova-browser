'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','renderer','app.js'),'utf8');
// Exercise the exact renderer configuration initialization and settings handlers.
// This is an isolated source/DOM-control harness, not a native Electron test.
const configBlock=source.slice(source.indexOf('const ENG = {'),source.indexOf('const MAX_TABS='));
const settingsBlock=source.slice(source.indexOf('panels.settings = (p) => {'),source.indexOf('/* ============ справка по существующим командам'));
assert.ok(configBlock.includes('nova.cfg')&&settingsBlock.includes("$('#se', p)")&&settingsBlock.includes("$('#une', p)"));
function fixture({engine='google',ultraNewEnv=true}={}){
 const initial={engine,ultraNewEnv,theme:'dark',future:{retain:['value',1]},unchanged:'retain'};
 let stored=JSON.stringify(initial),fail=false,writes=0,refresh=0;
 const toasts=[],controls={se:{value:engine},une:{checked:ultraNewEnv}},panel={innerHTML:''};
 const localStorage={getItem:k=>{assert.equal(k,'nova.cfg');return stored;},setItem(k,v){assert.equal(k,'nova.cfg');writes++;if(fail)throw new Error('simulated unavailable storage');stored=v;}};
 const ctx=vm.createContext({localStorage,matchMedia:()=>({matches:false,addEventListener(){}}),TimurThemes:{preference:x=>x,resolved:x=>x,apply(){}},document:{documentElement:{}},nova:{theme:()=>true},panels:{},S:{info:{version:'fixture'},sessionReadOnly:false},panelHeader:t=>t,esc:s=>String(s),renderThemePicker(){},$:(s,p)=>{assert.equal(p,panel);return controls[s.slice(1)]||null;},refreshLocalStarts(){refresh++;},toast:s=>toasts.push(s)});
 vm.runInContext(configBlock+'\n'+settingsBlock,ctx);ctx.panels.settings(panel);
 function set(name,v){const el=controls[name];if(name==='se')el.value=v;else el.checked=v;el.onchange({target:el});}
 return {set,controls,toasts,setFail:v=>fail=v,raw:()=>stored,stored:()=>JSON.parse(stored),live:()=>JSON.parse(vm.runInContext('JSON.stringify(cfg)',ctx)),counts:()=>({writes,refresh}),initial};
}
test('successful search preference keeps unknown configuration fields and refreshes local starts once',()=>{
 const f=fixture();f.set('se','ddg');assert.equal(f.live().engine,'ddg');assert.deepEqual(f.stored(),{...f.initial,engine:'ddg'});assert.deepEqual(f.counts(),{writes:1,refresh:1});assert.equal(f.toasts.length,0);
});
test('failed search preference write leaves previous live, persisted and visible selection; no refresh',()=>{
 const f=fixture();const raw=f.raw();f.setFail(true);assert.doesNotThrow(()=>f.set('se','bing'));assert.equal(f.live().engine,'google');assert.equal(f.controls.se.value,'google');assert.equal(f.raw(),raw);assert.deepEqual(f.counts(),{writes:1,refresh:0});assert.match(f.toasts.pop(),/Не удалось сохранить/);
});
test('failed Ultra checkbox write preserves previous behavior and visible checked state in both directions',()=>{
 for(const ultraNewEnv of [true,false]){const f=fixture({ultraNewEnv});const raw=f.raw();f.setFail(true);assert.doesNotThrow(()=>f.set('une',!ultraNewEnv));assert.equal(f.live().ultraNewEnv,ultraNewEnv);assert.equal(f.controls.une.checked,ultraNewEnv);assert.equal(f.raw(),raw);assert.deepEqual(f.counts(),{writes:1,refresh:0});assert.match(f.toasts.pop(),/Не удалось сохранить/);}
});
test('later successful setting change after failure persists only selected field, without stale optimistic mutation',()=>{
 const f=fixture();f.setFail(true);assert.doesNotThrow(()=>f.set('se','bing'));f.setFail(false);f.set('une',false);assert.equal(f.live().engine,'google');assert.deepEqual(f.stored(),{...f.initial,ultraNewEnv:false});assert.equal(f.controls.une.checked,false);assert.equal(f.counts().refresh,0);
});
test('unchanged controls and unsupported search engine do not rewrite state or refresh local pages',()=>{
 const f=fixture();const raw=f.raw();f.set('se','google');f.set('une',true);f.set('se','toString');assert.equal(f.controls.se.value,'google');assert.equal(f.live().engine,'google');assert.equal(f.raw(),raw);assert.deepEqual(f.counts(),{writes:0,refresh:0});assert.match(f.toasts.pop(),/Не удалось сохранить/);
});

test('successful Ultra changes persist both directions without touching search or refreshing pages',()=>{
 for(const ultraNewEnv of [true,false]){const f=fixture({engine:'ddg',ultraNewEnv});f.set('une',!ultraNewEnv);assert.equal(f.live().ultraNewEnv,!ultraNewEnv);assert.deepEqual(f.stored(),{...f.initial,ultraNewEnv:!ultraNewEnv});assert.equal(f.controls.une.checked,!ultraNewEnv);assert.deepEqual(f.counts(),{writes:1,refresh:0});assert.equal(f.toasts.length,0);}
});
test('failed Ultra change is not accidentally persisted by a later successful search change',()=>{
 const f=fixture();f.setFail(true);assert.doesNotThrow(()=>f.set('une',false));f.setFail(false);f.set('se','ddg');assert.deepEqual(f.stored(),{...f.initial,engine:'ddg'});assert.equal(f.live().ultraNewEnv,true);assert.equal(f.controls.une.checked,true);assert.equal(f.counts().refresh,1);
});
