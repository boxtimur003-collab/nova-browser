'use strict';
// Pure decoder, no storage writes. A partially recovered checkpoint is never
// replaced by startup/navigation; replacement requires a deliberate UI action.
(function (scope) {
  const MAX_CHECKPOINT=1024*1024;
  const decode=(raw,envIds,limit,safeUrl)=>{
    const result={entries:[],active:0,writable:true};
    if(raw===null)return result;
    if(typeof raw!=='string'||raw.length>MAX_CHECKPOINT)return {...result,writable:false};
    let value;
    try{value=JSON.parse(raw);}catch{return {...result,writable:false};}
    if(!value||typeof value!=='object'||Array.isArray(value)||!Array.isArray(value.list))return {...result,writable:false};
    result.writable=value.list.length<=limit;
    if(!Number.isInteger(value.active)||value.active<0||value.active>=Math.max(1,value.list.length))result.writable=false;
    else result.active=value.active;
    for(let i=0;i<Math.min(value.list.length,limit);i++){
      const it=value.list[i];
      if(!it||typeof it!=='object'||Array.isArray(it)||!['normal','ultra'].includes(it.mode)||
        (it.mode==='ultra'&&(!envIds.has(it.env)||typeof it.env!=='string'))||
        (it.url!==null&&typeof it.url!=='string')){result.writable=false;continue;}
      const url=it.url===null?null:safeUrl(it.url);
      if(it.url!==null&&!url){result.writable=false;continue;}
      result.entries.push({mode:it.mode,env:it.mode==='ultra'?it.env:null,url,source:i});
    }
    return result;
  };
  if(typeof module==='object'&&module.exports)module.exports={decode};
  else scope.TimurCheckpoint={decode};
})(typeof globalThis==='object'?globalThis:this);
