const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../dist/Booth_Ledger.html'),'utf8');
const nav={innerHTML:''},main={innerHTML:''},handlers={},store={};
let selectorMap={'.nav':nav,'#main':main},calls=0,fail=false,accountKey='a'.repeat(64),enabled=false,enables=0,disables=0;
const fixture=k=>fs.readFileSync(path.join(__dirname,'../fixtures',k+'.csv'),'utf8');
const bridge={status:async()=>({enabled,canEnable:true}),enable:async()=>{enables++;enabled=true;return {enabled,canEnable:true};},disable:async()=>{disables++;enabled=false;return {enabled,canEnable:true};},sync:async c=>{assert.equal(enabled,true);calls++;assert.equal(c.mall,'examplemall');assert.equal(c.username,'dummy-name');assert.equal(c.password,'dummy-password');if(fail)return {error:'Test login failed'};return {accountKey,bundle:{source:'ricochet',asOf:'2026-12-29',...Object.fromEntries(['inventory','pending','history'].map(k=>[k,fixture(k)]))}};}};
let document={querySelector:s=>selectorMap[s],addEventListener:(ev,fn)=>handlers[ev]=fn};
const ctx=vm.createContext({document,window:{scrollTo(){},boothConnector:bridge},localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>store[k]=v},Intl,Date,console,confirm:()=>true,alert:m=>{throw Error(m);}});
for(const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(code,ctx);
const go=page=>handlers.click({target:{closest:()=>({dataset:{go:page}})}});
const input=value=>({value});
async function sync(mall="ExampleMall"){
 go('Data sources');assert.match(main.innerHTML,/Sign in & sync/);assert.doesNotMatch(main.innerHTML,/Connect test account|Test Ricochet|development connection|id="live-booth"/);
 let pw=input('dummy-password'),btn={disabled:false},msg={textContent:''};
 Object.assign(selectorMap,{'#live-msg':msg,'#live-mall':input(mall),'#live-user':input('dummy-name'),'#live-password':pw});
 await handlers.submit({preventDefault(){},target:{id:'live-form',querySelector:()=>btn}});
 assert.equal(pw.value,'');
}
(async()=>{
 await new Promise(resolve=>setImmediate(resolve));assert.match(main.innerHTML,/<h1>Dashboard<\/h1>/);assert.doesNotMatch(main.innerHTML,/Sign in & sync/);go('Data sources');assert.match(main.innerHTML,/Sign in & sync/);assert.doesNotMatch(main.innerHTML,/Connect test account|development connection|Test Ricochet/);assert.equal(enables,0);assert.equal(calls,0);await sync();assert.match(main.innerHTML,/Ricochet sync completed: 8 inventory records and 4 sale lines/);
 let saved=JSON.parse(store['booth-ledger-local-v1']);assert.equal(saved.snap.source,'ricochet');assert.equal(saved.booth,'My booth');assert.equal(saved.accountKey,accountKey);assert.doesNotMatch(JSON.stringify(saved),/dummy-password|dummy-name/);
 vm.runInContext('real={...real,booth:\'Existing local label\'}',ctx);go('Inventory');handlers.change({target:{id:'',classList:{contains:s=>s==='unitcost'},value:'9.00',dataset:{id:'0002'},setCustomValidity(){},reportValidity(){}}});
 await sync("https://EXAMPLEMALL.ricoconsign.com/login");saved=JSON.parse(store['booth-ledger-local-v1']);assert.equal(saved.costs['0002'],900);assert.equal(saved.booth,'Existing local label');assert.equal(saved.snap.sales.length,4);
 const before=store['booth-ledger-local-v1'];fail=true;await sync();assert.match(main.innerHTML,/Test login failed Existing snapshot unchanged/);assert.equal(store['booth-ledger-local-v1'],before);
 fail=false;accountKey='b'.repeat(64);await sync();assert.match(main.innerHTML,/different Ricochet account/);assert.equal(store['booth-ledger-local-v1'],before);
 await sync("https://examplemall.ricoconsign.com.evil.invalid/login");assert.match(main.innerHTML,/Enter your mall code or its HTTPS Ricochet login address/);assert.equal(store["booth-ledger-local-v1"],before);
 assert.equal(calls,4);assert.equal(enables,4);assert.equal(disables,4);assert.equal(enabled,false);console.log('Android UI harness passed: direct sign-in, on-demand native gate, no simulated-account wording, login, stored costs, repeat sync, error preservation, account isolation and no credential persistence.');
})().catch(e=>{console.error(e);process.exitCode=1;});
