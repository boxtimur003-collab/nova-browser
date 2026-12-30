'use strict';
// Мост между интерфейсом браузера (renderer) и главным процессом.
const { contextBridge, ipcRenderer } = require('electron');
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);
const ALLOWED = ['open-tab', 'cmd', 'download', 'storage:error', 'find:result', 'find:closed'];

contextBridge.exposeInMainWorld('nova', {
  info: () => inv('app:info'),
  theme: (value) => inv('chrome:theme', value),
  prepare: (partition, mode) => inv('session:prepare', partition, mode),
  incogReset: (partition) => inv('incog:reset', partition),
  activeGuest: (id,open,epoch) => inv('guest:active',id,open,epoch),
  findGuest: (id,query,direction,generation,epoch) => inv('guest:find',id,query,direction,generation,epoch),
  recoverBack: (id,failed,target) => inv('guest:recover-back',id,failed,target),
  zoomGuest: (id,action) => inv('guest:zoom',id,action),
  stopFind: (id,epoch) => inv('guest:stop-find',id,epoch),
  envs: {
    list: () => inv('env:list'),
    create: () => inv('env:create'),
    rename: (id, name) => inv('env:rename', id, name),
    touch: (id) => inv('env:touch', id),
    remove: (id) => inv('env:remove', id)
  },
  bookmarks: {
    prepare:(id,epoch)=>inv('bookmark:prepare',id,epoch),
    cancel:token=>inv('bookmark:cancel',token),
    add:(token,title,confirmed)=>inv('bookmark:add',token,title,confirmed),
    list:(id,epoch,q)=>inv('bookmark:list',id,epoch,q),
    edit:(id,epoch,activation,entryId,revision,title,confirmed)=>inv('bookmark:edit',id,epoch,activation,entryId,revision,title,confirmed),
    remove:(id,epoch,activation,entryId,revision,confirmed)=>inv('bookmark:remove',id,epoch,activation,entryId,revision,confirmed)
  },
  history: {
    add: (url, title) => inv('history:add', url, title),
    list: (q) => inv('history:list', q),
    clear: () => inv('history:clear')
  },
  vault: {
    status: () => inv('vault:status'),
    setPin: (pin) => inv('vault:setPin', pin),
    unlock: (pin) => inv('vault:unlock', pin),
    lock: () => inv('vault:lock'),
    list: () => inv('vault:list'),
    add: (origin,username,password,confirmed) => inv('vault:add',origin,username,password,confirmed),
    edit: (id,revision,origin,username,password,confirmed) => inv('vault:edit',id,revision,origin,username,password,confirmed),
    reveal: (id,revision) => inv('vault:reveal',id,revision),
    remove: (id,revision,confirmed) => inv('vault:remove',id,revision,confirmed)
  },
  on: (ch, fn) => { if (ALLOWED.includes(ch)) ipcRenderer.on(ch, (_e, ...a) => fn(...a)); }
});
