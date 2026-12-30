'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Readable}=require('node:stream');
const {retrieve}=require('../desktop/ricochet-connector.cjs');
const {createConnectorService}=require('../desktop/connector-service.cjs');
const E=require('../src/engine.js');
const fixture=k=>fs.readFileSync(path.join(__dirname,'../fixtures',k+'.csv'),'utf8');
const bundle={source:'ricochet',asOf:'2026-12-29',...Object.fromEntries(['inventory','pending','history'].map(k=>[k,fixture(k)]))};
const credentials=()=>({mall:'examplemall',username:'fictional-user',password:'fictional-password'});
function driver({bad=false,redirect=false}={}){
 const calls=[],origin='https://examplemall.ricoconsign.com';let current='',section='',closed=0;
 const locator=(name)=>({count:async()=>1,nth(){return this;},isVisible:async()=>true,fill:async()=>{calls.push('fill '+name);},click:async()=>{calls.push(name);if(['Inventory','Payout','Payout History'].includes(name))section=name;}});
 const page={url:()=>current,goto:async url=>{calls.push(url);current=redirect?'https://unrelated.invalid/login':url;},getByLabel:r=>locator(r.source.includes('password')?'password':'username'),locator, getByRole:(_role,o)=>locator(typeof o.name==='string'?o.name:'login'),getByText:locator,waitForEvent:async()=>{assert.ok(section);let k={'Inventory':'inventory','Payout':'pending','Payout History':'history'}[section];return {suggestedFilename:()=>k+'.csv',createReadStream:async()=>Readable.from([Buffer.from(bad&&k==='history'?'not,a,valid,export':fixture(k))])};}};
 const context={setDefaultTimeout(){},route:async(_pattern,handler)=>{let allow=0,deny=0;await handler({request:()=>({url:()=>origin+'/login'}),continue:()=>allow++,abort:()=>deny++});await handler({request:()=>({url:()=> 'https://unrelated.invalid/'}),continue:()=>allow++,abort:()=>deny++});assert.equal(allow,1);assert.equal(deny,1);},newPage:async()=>page,close:async()=>{closed++;}};
 const launch=async()=>({newContext:async()=>context,close:async()=>{closed++;}});
 return {launch,calls,closed:()=>closed};
}
test('desktop connector runs sign-in and all three portal export flows with mocked driver',async()=>{
 const d=driver();const result=await retrieve(credentials(),{launch:d.launch,now:()=>bundle.asOf});
 assert.deepEqual(d.calls,['https://examplemall.ricoconsign.com/login','fill username','fill password','login','Inventory','More','Export','Payout','Export','Payout History','Export']);
 assert.equal(E.normalize(result).sales.length,4);assert.equal(d.closed(),2);
});
test('cross-origin redirect stops before any credentials are filled',async()=>{
 const d=driver({redirect:true});await assert.rejects(retrieve(credentials(),{launch:d.launch}),/redirected outside/);assert.equal(d.calls.length,1);assert.equal(d.closed(),2);
});
test('invalid CSV is rejected and browser is closed',async()=>{
 const d=driver({bad:true});await assert.rejects(retrieve(credentials(),{launch:d.launch,now:()=>bundle.asOf}),/unsupported export set/);assert.equal(d.closed(),2);
});
test('disabled desktop mode never invokes connector',async()=>{
 let calls=0;const s=createConnectorService({connector:async()=>{calls++;return bundle;}});assert.equal(s.status().enabled,false);assert.match((await s.sync(credentials())).error,/disabled/);assert.equal(calls,0);
});
test('service rejects invalid mall addressing',async()=>{
 const s=createConnectorService({enabled:true,connector:async()=>{throw Error('should not run');}});assert.match((await s.sync({...credentials(),mall:'evil.com/login'})).error,/subdomain/);
});
test('successful sync validates bundle, binds account and never returns credentials',async()=>{
 let seen;const s=createConnectorService({enabled:true,connector:async c=>{seen=c;return bundle;}});let c=credentials(),a=await s.sync(c);assert.equal(s.status().enabled,true);assert.equal(a.bundle.source,'ricochet');assert.equal(a.accountKey.length,64);assert.equal(seen.password,'');assert.equal(c.password,'');assert.doesNotMatch(JSON.stringify(a),/fictional-password|fictional-user/);
 let b=await s.sync({...credentials(),username:'other'});assert.notEqual(b.accountKey,a.accountKey);
});
test('service rejects invalid exports, does not leak arbitrary errors and limits concurrent sync',async()=>{
 let release;const s=createConnectorService({enabled:true,connector:()=>new Promise(resolve=>{release=resolve;})});let first=s.sync(credentials());assert.match((await s.sync(credentials())).error,/already running/);release({...bundle,history:'invalid'});assert.match((await first).error,/validation/);
 const failure=createConnectorService({enabled:true,connector:async()=>{throw Error('secret username');}});assert.equal((await failure.sync(credentials())).error,'Ricochet sync failed. Existing records are unchanged.');
});
