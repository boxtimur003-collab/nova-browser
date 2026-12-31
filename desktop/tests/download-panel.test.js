const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'../renderer/app.js'),'utf8').replace(/\r\n/g,'\n');
const a=app.indexOf('function downloadRow(d){')>=0?app.indexOf('function downloadRow(d){'):app.indexOf('panels.downloads = (p) => {');
const b=app.indexOf('\npanels.envs',a);
const c=app.indexOf("  nova.on('download', (d) => {");
const d=app.indexOf('\n\n  const envMap',c);
assert.ok(a>=0&&b>a&&c>=0&&d>c);
function fixture(){
 const counts={creates:0,clears:0};const toasts=[];
 let list=null;
 const makeList=()=>({
  children:[], get firstElementChild(){return this.children[0]||null},
  set textContent(value){counts.clears++;this.children=[]},
  set innerHTML(value){this.children=[{html:value,classList:{contains:c=>c==='empty-state'}}]},
  replaceChildren(){counts.clears++;this.children=[]},
  appendChild(row){row.parentElement=this;this.children.push(row)},
  prepend(row){row.parentElement=this;this.children.unshift(row)}
 });
 const panel={set innerHTML(value){list=makeList()}};
 const listeners={},panels={},S={dl:new Map(),panel:'downloads'};
 const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const context=vm.createContext({S,panels,Math,esc,panelHeader:s=>s,toast:x=>toasts.push(x),
  h(tag,cls,html){counts.creates++;return{tag,cls,html,classList:{contains:c=>c===cls},replaceWith(other){const p=this.parentElement;other.parentElement=p;p.children[p.children.indexOf(this)]=other}}},
  nova:{on(name,fn){listeners[name]=fn}},$(sel){return sel==='#dl'?list:panel},
  document:{getElementById(id){return list?.children.find(n=>n.id===id)||null}}
 });
 vm.runInContext(app.slice(a,b)+'\n'+app.slice(c,d),context);
 function item(id,state='completed',received=100,total=100,name='synthetic-'+id){return {id,name,state,received,total}}
 return {counts,toasts,S,item,clear(){counts.creates=counts.clears=0},
  send:data=>listeners.download(data),open:()=>panels.downloads(panel),rows:()=>list.children,
  dropPanel:()=>{list=null}};
}

test('repeated download progress touches only its own row in a long ordinary session',()=>{
 const f=fixture();
 for(let id=1;id<=100;id++)f.S.dl.set(id,f.item(id));
 f.open();const before=f.rows().slice();f.clear();
 for(let received=1;received<=500;received++)f.send(f.item(100,'progressing',received,500));
 assert.equal(f.rows().length,100);
 assert.equal(f.counts.creates,500);
 assert.equal(f.counts.clears,0);
 assert.ok(f.rows().slice(1).every((node,i)=>node===before[i+1]));
 assert.match(f.rows()[0].html,/100%/);
});
test('new transfer prepends, existing transfer retains its position and neighboring node identity',()=>{
 const f=fixture();f.open();f.send(f.item(1,'progressing',0,100));const first=f.rows()[0];
 assert.equal(f.rows().length,1);assert.match(first.html,/0%/);
 f.send(f.item(2,'progressing',2,100));const second=f.rows()[0];assert.equal(f.rows()[1],first);
 f.send(f.item(1,'completed'));assert.equal(f.rows()[0],second);assert.match(f.rows()[1].html,/Готово/);
 assert.equal(f.toasts.length,1);assert.equal(f.rows().length,2);
});
test('determinate, unknown-size, interrupted and canceled display remains intact',()=>{
 const f=fixture();f.open();f.send(f.item(1,'progressing',25,100,'<local>'));
 assert.match(f.rows()[0].html,/&lt;local&gt;/);assert.match(f.rows()[0].html,/aria-valuenow="25"/);
 f.send(f.item(1,'progressing',25,0));
 assert.match(f.rows()[0].html,/indeterminate/);assert.doesNotMatch(f.rows()[0].html,/aria-valuenow/);
 f.send(f.item(1,'interrupted'));assert.match(f.rows()[0].html,/Прервано/);assert.doesNotMatch(f.rows()[0].html,/progressbar/);
 f.send(f.item(1,'cancelled'));assert.match(f.rows()[0].html,/Отменено/);
});
test('closed panel receives data without DOM mutations and reopening shows current latest state',()=>{
 const f=fixture();f.open();f.S.panel=null;f.clear();f.send(f.item(1,'progressing',10,100));
 assert.equal(f.counts.creates,0);assert.equal(f.counts.clears,0);
 f.S.panel='downloads';f.open();assert.equal(f.rows().length,1);assert.match(f.rows()[0].html,/10%/);
});
test('event while panel mount is pending builds the current list once',()=>{
 const f=fixture();f.S.dl.set(1,f.item(1));f.dropPanel();f.send(f.item(2,'progressing',50,100));
 assert.equal(f.rows().length,2);assert.match(f.rows()[0].html,/50%/);assert.match(f.rows()[1].html,/Готово/);
});
