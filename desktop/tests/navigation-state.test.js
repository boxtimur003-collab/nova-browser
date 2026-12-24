'use strict';
const assert=require('node:assert/strict');const {test}=require('node:test');const n=require('../renderer/navigation-state');
const A='https://a.test/',B='https://b.test/',C='https://c.test/';
function fixture(){const t={url:A,committedUrl:A};return t;}
test('current main failure persists after stop and unrelated late commit, retry uses same target',()=>{
 const t=fixture(),g=n.begin(t,B,true);assert.equal(n.started(t,B),true);assert.equal(t.navGeneration,g);
 assert.equal(n.fail(t,B,-105),true);assert.equal(t.failed,true);assert.equal(t.failedUrl,B);assert.equal(t.committedUrl,A);
 t.loading=false;assert.equal(n.commit(t,A),false);assert.equal(n.commit(t,B),false);assert.equal(t.failed,true);
 n.begin(t,t.failedUrl,true);assert.equal(n.started(t,B),true);assert.equal(n.commit(t,B),true);assert.equal(t.failed,false);assert.equal(t.committedUrl,B);
});
test('stale different target, aborted event and late failure after commit ignored',()=>{
 const t=fixture();n.begin(t,B,true);n.begin(t,C,true);assert.equal(n.started(t,B),false);assert.equal(n.fail(t,B,-105),false);
 assert.equal(n.started(t,C),true);assert.equal(n.fail(t,C,-3),false);assert.equal(n.commit(t,C),true);assert.equal(n.fail(t,C,-105),false);assert.equal(n.commit(t,B),false);assert.equal(t.committedUrl,C);
});
test('redirected current attempt fails at final safe URL; unknown target no synthetic retry',()=>{
 const t=fixture();n.begin(t,B,true);n.started(t,B);assert.equal(n.redirect(t,C),true);assert.equal(n.fail(t,B,-105),false);assert.equal(n.fail(t,C,-202),true);assert.equal(t.failedUrl,C);
 n.begin(t,null,false);assert.equal(n.fail(t,null,-1),true);assert.equal(t.failedUrl,null);
});
test('history start clears failure only on next main attempt, cancellation never records failure',()=>{
 const t=fixture();n.begin(t,B,true);n.started(t,B);n.fail(t,B,-105);n.begin(t,null,false,true);
 assert.equal(n.fail(t,B,-105),false);n.started(t,A);n.commit(t,A);assert.equal(t.failed,false);
 n.begin(t,C,true);n.cancel(t);assert.equal(t.url,A);assert.equal(t.failed,false);assert.equal(n.fail(t,C,-105),false);
});
test('in-page committed same-origin updates clear wait without falsely accepting cross-origin stale',()=>{
 const t=fixture();assert.equal(n.commit(t,A+'#part',true),true);assert.equal(t.loading,false);assert.equal(n.commit(t,B,true),false);
});
