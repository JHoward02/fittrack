const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../dist/Booth_Ledger.html'),'utf8');
const nav={innerHTML:''},main={innerHTML:''},handlers={},store={};
let selectorMap={'.nav':nav,'#main':main};
let document={querySelector:s=>selectorMap[s],addEventListener:(ev,fn)=>handlers[ev]=fn};
const ctx=vm.createContext({document,window:{scrollTo(){}},localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>store[k]=v},Intl,Date,console,confirm:()=>true,alert:m=>{throw Error(m);}});
for(const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(code,ctx);
assert.match(main.innerHTML,/Demo workspace/);assert.match(main.innerHTML,/\$113\.00/);
function go(page){return handlers.click({target:{closest:()=>({dataset:{go:page}})}});}
function click(id){return handlers.click({target:{id,closest:()=>null}});}
go('Data sources');assert.match(main.innerHTML,/Live mode disabled/);assert.match(main.innerHTML,/type="file"/);
function input(value){return {value};}
const fixture=k=>fs.readFileSync(path.join(__dirname,'../fixtures',k+'.csv'),'utf8');
function file(k){return {files:[{size:fixture(k).length,text:async()=>fixture(k)}]};}
async function run(){
let msg={className:'',textContent:''},btn={disabled:false};Object.assign(selectorMap,{'#import-msg':msg,'#file-inventory':file('inventory'),'#file-pending':file('pending'),'#file-history':file('history'),'#booth':input('Test booth'),'#snapshot':input('2026-12-29')});
await handlers.submit({preventDefault(){},target:{id:'import-form',querySelector:()=>btn}});
assert.match(main.innerHTML,/Imported 8 inventory records and 4 sale lines/);assert.match(main.innerHTML,/Test booth/);assert.doesNotMatch(main.innerHTML,/Demo workspace/);
assert.equal(JSON.parse(store['booth-ledger-local-v1']).snap.sales.length,4);
go('Inventory');assert.match(main.innerHTML,/Brass table lamp/);
let el={id:'',classList:{contains:s=>s==='unitcost'},value:'9.00',dataset:{id:'0002'},setCustomValidity(){},reportValidity(){}};handlers.change({target:el});assert.equal(JSON.parse(store['booth-ledger-local-v1']).costs['0002'],900);
go('Payouts & costs');assert.match(main.innerHTML,/30\.80/);handlers.change({target:{...el,classList:{contains:s=>s==='receipt'},value:'29.80',dataset:{id:'2026-12-26|204'}}});assert.match(main.innerHTML,/-\$1\.00/);
go('Sales');assert.match(main.innerHTML,/Framed landscape/);go('Data sources');selectorMap['#file-pending']=file('inventory');await handlers.submit({preventDefault(){},target:{id:'import-form',querySelector:()=>btn}});assert.match(msg.textContent,/Existing snapshot unchanged/);assert.equal(JSON.parse(store['booth-ledger-local-v1']).snap.sales.length,4);
const realBefore=store['booth-ledger-local-v1'];
await click('test-connect');assert.match(main.innerHTML,/Connected \(test only\)/);assert.match(main.innerHTML,/Test sync completed: 8 inventory records and 4 sale lines/);
assert.equal(JSON.parse(store['booth-ledger-test-v1']).sample.snap.source,'sandbox');
await click('test-sync');assert.match(main.innerHTML,/Test sync completed: 9 inventory records and 5 sale lines/);
let saved=JSON.parse(store['booth-ledger-test-v1']);assert.equal(saved.sample.snap.sales.length,5);
await click('test-sync');assert.equal(JSON.parse(store['booth-ledger-test-v1']).sample.snap.sales.length,5);
await click('test-invalid');assert.match(main.innerHTML,/grand total does not reconcile/);assert.equal(JSON.parse(store['booth-ledger-test-v1']).sample.snap.sales.length,5);
await click('test-expire');assert.match(main.innerHTML,/Authorization expired/);
await click('test-connect');assert.match(main.innerHTML,/Connected \(test only\)/);
await click('test-dashboard');assert.match(main.innerHTML,/\$158\.00/);assert.match(main.innerHTML,/Demo workspace/);
go('Data sources');await click('test-disconnect');assert.match(main.innerHTML,/Not connected/);
assert.equal(store['booth-ledger-local-v1'],realBefore);await click('use-real');assert.match(main.innerHTML,/Test booth · Vendor performance/);assert.match(main.innerHTML,/\$113\.00/);
console.log('UI harness passed: manual imports, sandbox test connect, refresh, idempotence, failure handling, expiry, reauthorization, disconnect, and real data isolation. Not a real browser layout test.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
