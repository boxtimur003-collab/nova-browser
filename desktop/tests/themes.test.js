'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const T=require('../renderer/themes');
const luminance=hex=>{
 assert.match(hex,/^#[0-9a-f]{6}$/i);
 const [r,g,b]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*r+.7152*g+.0722*b;
};
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
test('legacy preference and static allowlist, system resolution; unknown values fall back without CSS parsing',()=>{
 assert.equal(T.options.length,11);assert.equal(T.preference('system'),'system');assert.equal(T.preference('dark'),'dark');assert.equal(T.preference('light'),'light');
 assert.equal(T.resolved('system',true),'light');assert.equal(T.resolved('system',false),'dark');
 for(const x of ['__proto__','constructor','url(https://fixture.test)',{},null,undefined]){assert.equal(T.has(x),false);assert.equal(T.preference(x),'dark');assert.equal(T.resolved(x),'dark');}
 const properties={},root={dataset:{},style:{setProperty:(k,v)=>properties[k]=v}};
 for(const p of Object.values(T.palettes)){assert.equal(T.apply(root,p.id),p);assert.equal(root.dataset.theme,p.id);assert.equal(root.style.colorScheme,p.scheme);assert.equal(properties['--bg'],p.colors.bg);}
 assert.ok(Object.isFrozen(T.palettes)&&Object.values(T.palettes).every(p=>Object.isFrozen(p.colors)));
});
test('all original palettes meet WCAG AA text and 3:1 control borders on actual chrome surfaces',()=>{
 for(const p of Object.values(T.palettes)){
  const v=p.colors;
  for(const a of ['txt','dim','acc','incog','ultra','danger','warning'])for(const b of ['bg','bg2','surf','hover'])assert.ok(contrast(v[a],v[b])>=4.5,p.id+' '+a+'/'+b);
  for(const b of ['bg','bg2','surf'])assert.ok(contrast(v.line,v[b])>=3,p.id+' line/'+b);
  assert.ok(contrast('#ffffff',v['acc-bg'])>=4.5,p.id+' primary button');
 }
});
test('desktop and Android local start pages embed exactly the canonical theme tokens, no CSP expansion',()=>{
 const desktop=fs.readFileSync(path.resolve(__dirname,'../renderer/start.html'),'utf8');
 const android=fs.readFileSync(path.resolve(__dirname,'../../android/app/src/main/assets/start.html'),'utf8');
 assert.equal(desktop,android);
 // Git's Windows checkout can use CRLF. Accept either line terminator
 // during marker extraction only; raw desktop/Android equality remains above,
 // and every complete palette declaration must still match exactly.
 const checkPaletteBlock=(source)=>{
  const block=source.match(/\/\* TIMUR_THEME_PALETTES_BEGIN \*\/\r?\n([\s\S]*?)\r?\n\/\* TIMUR_THEME_PALETTES_END \*\//)?.[1];
  assert.ok(block);
  const lines=block.split(/\r?\n/);
  for(const p of Object.values(T.palettes)){
   const expected=':root[data-theme="'+p.id+'"]{color-scheme:'+p.scheme+';'+Object.entries(p.colors).map(([k,v])=>'--'+k+':'+v).join(';')+';--glass:var(--surf);--glow:'+p.colors.acc+'12}';
   assert.ok(lines.includes(expected),p.id+' start tokens');
  }
  assert.equal(lines.length,Object.keys(T.palettes).length);
 };
 checkPaletteBlock(desktop);
 checkPaletteBlock(desktop.replace(/\r?\n/g,'\n'));
 checkPaletteBlock(desktop.replace(/\r?\n/g,'\r\n'));
 assert.throws(()=>checkPaletteBlock(desktop.replace('--glow:#a7b5ff12','--glow:#00000012')),/dark start tokens/);
 assert.match(desktop,/default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'/);
 assert.ok(desktop.includes(JSON.stringify(Object.keys(T.palettes))+".includes(theme)?theme:'dark'"));
});
