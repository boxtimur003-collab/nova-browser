'use strict';
// Original static local palettes. No remote assets, user-supplied CSS, or
// animation. Main and chrome share this allowlist; start-page copies are
// parity-checked by tests and use the exact same tokens.
(function(scope){
  const tokens=['bg','bg2','surf','line','txt','dim','acc','acc-bg','incog','ultra','danger','hover','warning'];
  const rows=[
    ['dark','Тёмная','dark','#141a26','#1d2635','#242f41','#76879f','#edf3ff','#a8b5c9','#a7b5ff','#5367c2','#d9a8ff','#8ce5ee','#ffb4ba','#35435b','#edaa58'],
    ['light','Светлая','light','#f4f6fb','#e8edf6','#ffffff','#718096','#202b42','#53617b','#455bad','#4b61b8','#784ba4','#006a78','#a42d3c','#dbe4f3','#8f5010'],
    ['ocean','Тихий океан','dark','#101f2a','#18303f','#223e4d','#8099a6','#edf5f7','#b6c8cf','#8fdae8','#216d7a','#d8b8ff','#84e5c7','#ffb7bd','#315465','#f6bd81'],
    ['forest','Хвойный лес','dark','#14231f','#20322b','#2a4035','#859d8b','#eef4ed','#b8c8bc','#a8d7b4','#386a4c','#dcbcf7','#9ce8d5','#ffc0be','#395747','#e8bd78'],
    ['plum','Сливовые сумерки','dark','#211c2c','#30243d','#3c3048','#a08bb2','#f4edf8','#d0c0d8','#d6b7f4','#6d4b87','#f2caff','#a8e7e4','#ffbfca','#544261','#f2b987'],
    ['graphite','Графит','dark','#1d2024','#282c30','#34383d','#969da6','#f1f3f5','#c2c8ce','#a9c7e9','#45668e','#d8b9ed','#9fe2e2','#ffbabc','#444b54','#e9b879'],
    ['linen','Лён','light','#f3eee4','#ede5d7','#fffaf0','#807562','#2c302c','#55594c','#6e5126','#715633','#75469b','#00636a','#a12e38','#e2d7c3','#8a5119'],
    ['mint','Мята','light','#e9f2ee','#ddebe4','#f7fcf9','#71877a','#22362d','#485c51','#276747','#2e684b','#714d99','#09636b','#9c3d42','#d0e3d8','#8a5319'],
    ['mist','Серебряный туман','light','#edf2f5','#e0e8ee','#f9fbfd','#70879a','#26323d','#4d5e6d','#285f8e','#38658b','#74479b','#006b70','#aa3441','#d8e6ef','#92551b'],
    ['rose','Розовый рассвет','light','#f5edef','#f0e2e8','#fff9fa','#927584','#3a2b36','#6a5562','#88476c','#803d62','#72489e','#016b70','#a12b40','#ead6df','#8b531b']
  ];
  const palettes=Object.freeze(Object.fromEntries(rows.map(([id,label,scheme,...values])=>[id,Object.freeze({id,label,scheme,colors:Object.freeze(Object.fromEntries(tokens.map((key,i)=>[key,values[i]])))})])));
  const options=Object.freeze([{id:'system',label:'Как в системе'},...rows.map(([id,label])=>Object.freeze({id,label}))].map(Object.freeze));
  const has=id=>typeof id==='string'&&Object.prototype.hasOwnProperty.call(palettes,id);
  const preference=id=>id==='system'||has(id)?id:'dark';
  const resolved=(id,light=false)=>id==='system'?(light?'light':'dark'):has(id)?id:'dark';
  function apply(root,id){
    const p=palettes[resolved(id)];
    root.dataset.theme=p.id;
    root.style.colorScheme=p.scheme;
    for(const [key,value] of Object.entries(p.colors))root.style.setProperty('--'+key,value);
    return p;
  }
  const api=Object.freeze({tokens:Object.freeze(tokens),palettes,options,has,preference,resolved,apply});
  if(typeof module==='object'&&module.exports)module.exports=api;else scope.TimurThemes=api;
})(typeof globalThis==='object'?globalThis:this);
