'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const asset=n=>fs.readFileSync(path.join(__dirname,'../android/app/src/main/assets',n),'utf8');
function mockElement(name='',attrs={}) {
 return {innerText:name,textContent:name,children:[],disabled:false,value:'',clicked:0,
  getAttribute:k=>attrs[k]||null,getBoundingClientRect:()=>({width:20,height:20}),click(){this.clicked++;},dispatchEvent(){}};
}
function portal({ambiguous=false,action=null,formAction=null,blobType='text/csv',blobBody='Item,Amount\nExample,12.00\n',fetchFails=false}={}){
 const user=mockElement(),pass=mockElement(),login=mockElement('Sign in'),inv=mockElement('Inventory'),more=mockElement('More'),exp=mockElement('Export'),payout=mockElement('Payout'),history=mockElement('Payout History');
 if(action!==null){user.form=pass.form=login.form={action};}
 if(formAction!==null)login.getAttribute=k=>k==='formaction'?formAction:null;
 let buttons=[login],capturer,busy=false;
 const mockDocument={
  querySelectorAll(selector){
   if(selector==='label')return [];
   if(selector==='[aria-busy="true"],[role="progressbar"]')return busy?[mockElement('Loading')]:[];
   if(selector==='input[autocomplete="username"]')return [user];
   if(selector==='input[type="password"]')return [pass];
   if(selector.startsWith('button,a,'))return buttons;
   return [];
  },addEventListener(_name,fn){capturer=fn;}
 };
 function Input(){}Object.defineProperty(Input.prototype,'value',{set(v){this.value=v;}});
 login.click=()=>{login.clicked++;buttons=[inv,more,exp,payout,history];if(ambiguous)buttons.push(mockElement('Inventory'));};
 const window={},blob=new Blob([blobBody],{type:blobType}),objects=new Map();
 let created=0,fetchCalls=0,clicks=0;
 class PortalURL extends URL{
  static createObjectURL(value){const url='blob:https://examplemall.ricoconsign.com/generated-'+(++created);objects.set(url,value);return url;}
  static revokeObjectURL(url){objects.delete(url);}
 }
 class Anchor {
  constructor(href,download=''){this.href=href;this.download=download;}
  hasAttribute(n){return n==='download';}
  click(){clicks++;}
 }
 const ctx=vm.createContext({window,document:mockDocument,getComputedStyle:()=>({display:'block',visibility:'visible'}),HTMLInputElement:Input,HTMLAnchorElement:Anchor,Event:function(){},URL:PortalURL,Blob,TextDecoder,TextEncoder,Uint8Array,atob,location:{origin:'https://examplemall.ricoconsign.com'},fetch:async url=>{fetchCalls++;if(fetchFails||url.includes('/generated-')&&!objects.has(url))throw Error('expired');return {ok:true,blob:async()=>objects.get(url)||blob};}});
 vm.runInContext(asset('portal.js'),ctx);
 return {api:window.__boothPortal,user,pass,login,inv,more,exp,payout,history,window,objects,fetchCalls:()=>fetchCalls,clicks:()=>clicks,
  setBusy:v=>{busy=v;},create:value=>PortalURL.createObjectURL(value),revoke:url=>PortalURL.revokeObjectURL(url),
  detachedClick:url=>new Anchor(url).click(),
  trigger:()=>capturer({target:{closest:()=>({href:'blob:https://examplemall.ricoconsign.com/id',download:'inventory.csv'})}})};
}
test('Android document guard waits for a committed secure ready document and rejects other origins',()=>{
 const mall='https://examplemall.ricoconsign.com';
 function gate(origin,readyState='complete',documentElement={}) {
  const sandbox={window:{location:{origin}},document:{readyState,documentElement}};
  return(vm.runInNewContext(asset('portal-ready.js'),sandbox))(mall);
 }
 for(const transient of [undefined,'','null','about:blank'])assert.equal(gate(transient).state,'wait');
 assert.equal(gate(mall,'loading').state,'wait');
 assert.equal(gate(mall,'complete',null).state,'wait');
 assert.equal(gate(mall,'interactive').state,'ready');
 assert.equal(gate(mall).state,'ready');
 assert.equal(gate('https://other.ricoconsign.com').state,'wrongOrigin');
 assert.equal(gate('http://examplemall.ricoconsign.com').state,'wrongOrigin');
});
test('Android portal script uses visible login, then the three normal menu export actions',()=>{
 const p=portal();assert.equal(p.api.login('dummy','secret').state,'ok');assert.equal(p.user.value,'dummy');assert.equal(p.pass.value,'secret');assert.equal(p.login.clicked,1);
 for(const name of ['Inventory','More','Export','Payout','Export','Payout History','Export'])assert.equal(p.api.click(name).state,'ok');
 assert.equal(p.exp.clicked,3);assert.equal(p.history.clicked,1);
});
test('Android sign-in rejects off-origin actions before entering a password',()=>{
 const p=portal({action:'https://unrelated.invalid/login?token=secret'});
 const result=p.api.login('dummy','secret');assert.equal(result.state,'unsafeForm');assert.equal(result.origin,'https://unrelated.invalid');assert.equal(p.pass.value,'');assert.equal(p.login.clicked,0);
 const override=portal({action:'https://examplemall.ricoconsign.com/login',formAction:'https://elsewhere.invalid/auth'});
 assert.equal(override.api.login('dummy','secret').state,'unsafeForm');assert.equal(override.pass.value,'');
 const good=portal({action:'https://examplemall.ricoconsign.com/login'});
 assert.equal(good.api.login('dummy','secret').state,'ok');assert.equal(good.pass.value,'secret');
});
test('Ambiguous controls fail closed instead of choosing the first account or page',()=>{
 const p=portal({ambiguous:true});p.api.login('dummy','secret');assert.equal(p.api.click('Inventory').state,'wait');assert.equal(p.inv.clicked,0);
});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('Android portal captures a same-origin blob CSV through a normal link click',async()=>{
 const p=portal();p.api.arm();p.trigger();await settle();
 const data=p.api.read(0);assert.equal(data.state,'part');assert.equal(data.done,true);assert.match(data.chunk,/Example,12.00/);
 p.api.arm();p.api.blob('blob:https://unrelated.invalid/id','data.csv','text/csv');assert.equal(p.api.read(0).state,'wait');
});
test('Blob reader accepts generic or empty MIME metadata and passes decoded text for native schema validation',async()=>{
 for(const blobType of ['', 'text/plain','application/octet-stream','application/vnd.ms-excel']) {
   const p=portal({blobType});p.api.arm();p.api.blob('blob:https://examplemall.ricoconsign.com/id');await settle();
   assert.equal(p.api.read(0).state,'part');assert.match(p.api.read(0).chunk,/Item,Amount/);
 }
});
test('Export retains a generated Blob before the portal revokes its URL, including detached link clicks',async()=>{
 const fixture=fs.readFileSync(path.join(__dirname,'../fixtures/inventory.csv'),'utf8');
 const p=portal({fetchFails:true});p.api.arm();
 const url=p.create(new Blob([fixture],{type:'application/octet-stream'}));p.detachedClick(url);p.revoke(url);
 await settle();const data=p.api.read(0);assert.equal(data.state,'part');assert.equal(data.chunk,fixture);assert.equal(p.fetchCalls(),0);assert.equal(p.clicks(),1);
 // Native DownloadListener can arrive after revoke; the retained object still works.
 p.api.arm();const url2=p.create(new Blob([fixture]));p.revoke(url2);p.api.blob(url2);await settle();
 assert.equal(p.api.read(0).chunk,fixture);assert.equal(p.fetchCalls(),0);
});
test('Blob reader reports unavailable, oversized, empty, malformed text and stale captures without exposing URLs',async()=>{
 const fail=portal({fetchFails:true});fail.api.arm();fail.api.blob('blob:https://examplemall.ricoconsign.com/id');await settle();assert.equal(fail.api.read(0).reason,'unavailable');
 for(const [body,reason] of [['','empty'],[new Uint8Array([255,0,255]),'encoding'],[new Uint8Array(20*1024*1024+1),'large']]){
  const p=portal({blobBody:body});p.api.arm();p.trigger();await settle();assert.equal(p.api.read(0).reason,reason);
 }
 const p=portal();p.api.arm();p.trigger();p.api.arm();await settle();assert.equal(p.api.read(0).state,'wait');
});
test('Blob reader decodes BOM-marked UTF-16 exports',async()=>{
 const text='Item,Amount\r\nExample,12.00\r\n';
 const buf=Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')]);
 const p=portal({blobType:'',blobBody:buf});p.api.arm();p.trigger();await settle();assert.equal(p.api.read(0).chunk,text);
});
test('Android bridge reports disabled and reconstructs a sync result from bounded chunks',async()=>{
 let enabled=false,request,reads=0;
 const expected={bundle:{source:'ricochet'},accountKey:'local-test'};
 const payload=JSON.stringify(expected),parts=[payload.slice(0,20),payload.slice(20)];
 const native={
  status:()=>JSON.stringify({enabled,canEnable:true}),
  enable:()=>{enabled=true;return JSON.stringify({enabled,canEnable:true});},
  disable:()=>{enabled=false;return JSON.stringify({enabled,canEnable:true});},
  startSync:s=>{request=JSON.parse(s);return JSON.stringify({id:'test-id'});},
  readResult:(_id,offset)=>{let n=reads++;if(n===0)return JSON.stringify({state:'pending'});let part=parts[n-1];return JSON.stringify({state:'part',chunk:part,next:offset+part.length,done:n===2});},
  cancel:()=>{}
 };
 const window={BoothNative:native},ctx=vm.createContext({window,BoothNative:native,setTimeout:r=>r()});
 vm.runInContext(asset('android-bridge.js'),ctx);
 assert.equal((await window.boothConnector.status()).enabled,false);
 assert.equal((await window.boothConnector.enable()).enabled,true);
 const result=await window.boothConnector.sync({mall:'test',username:'u',password:'p'});
 assert.equal(result.accountKey,expected.accountKey);assert.deepEqual(request,{mall:'test',username:'u',password:'p'});
 assert.equal((await window.boothConnector.disable()).enabled,false);
});
test('Generated Android HTML loads narrow bridge before UI; standalone HTML has no mobile bridge',()=>{
 const android=asset('index.html'),html=fs.readFileSync(path.join(__dirname,'../dist/Booth_Ledger.html'),'utf8');
 assert.ok(android.indexOf('window.boothConnector = Object.freeze')<android.indexOf('const bridge=typeof window'));
 assert.doesNotMatch(html,/window\.boothConnector = Object\.freeze/);
 assert.match(android,/Content-Security-Policy/);
});

test('Repeated export polling preserves capture and clicks the visible Export only once per report',async()=>{
 const p=portal();p.api.login('dummy','secret');
 assert.equal(p.api.read(0).reason,'capture-not-armed');
 assert.equal(p.api.clickExport('report-0').state,'ok');
 assert.equal(p.api.read(0).reason,'awaiting-download');
 const blob=p.create(new Blob(['Item,Amount\nExample,12.00\n']));p.detachedClick(blob);p.revoke(blob);
 assert.equal(p.api.read(0).reason,'reading-download');
 p.api.ensureArmed('report-0');p.api.clickExport('report-0');
 await settle();assert.equal(p.exp.clicked,1);assert.equal(p.api.read(0).state,'part');
 p.api.ensureArmed('report-1');assert.equal(p.api.read(0).reason,'awaiting-download');
 p.api.clickExport('report-1');assert.equal(p.exp.clicked,2);
});
test('Assisted capture can be armed without clicking Export, and missing controls report the reason',async()=>{
 const p=portal();
 assert.equal(p.api.clickExport('report-0').reason,'control-not-found');
 p.api.ensureArmed('report-0');assert.equal(p.exp.clicked,0);
 p.trigger();await settle();assert.equal(p.api.read(0).state,'part');
});

test('Payout inline CSV download is decoded from percent-escaped or base64 data anchors without fetching',async()=>{
 const fixture=fs.readFileSync(path.join(__dirname,'../fixtures/pending.csv'),'utf8');
 for(const url of ['data:text/csv;charset=utf-8,'+encodeURIComponent(fixture),
  'data:application/vnd.ms-excel;base64,'+Buffer.from(fixture).toString('base64'),
  'data:text/csv;base64,'+Buffer.concat([Buffer.from([255,254]),Buffer.from(fixture,'utf16le')]).toString('base64')]){
  const p=portal({fetchFails:true});p.api.arm('report-1');
  p.detachedClick(url);await settle();
  const result=p.api.read(0);assert.equal(result.state,'part');assert.equal(result.chunk,fixture);assert.equal(p.fetchCalls(),0);
 }
 const p=portal();p.api.arm('report-1');p.detachedClick('data:text/html,<html>not CSV</html>');
 assert.equal(p.api.read(0).state,'wait');p.detachedClick('data:text/csv,%ZZ');await settle();assert.equal(p.api.read(0).reason,'encoding');
});
test('Payout export waits for report loading and allows only a single bounded retry when no capture appeared',()=>{
 const p=portal();p.api.login('dummy','secret');p.setBusy(true);
 assert.equal(p.api.clickExport('report-1').reason,'report-loading');assert.equal(p.exp.clicked,0);
 p.setBusy(false);assert.equal(p.api.clickExport('report-1').attempts,1);assert.equal(p.exp.clicked,1);
 assert.equal(p.api.retryExport('report-1').attempts,2);assert.equal(p.exp.clicked,2);
 assert.equal(p.api.retryExport('report-1').reason,'retry-not-needed');assert.equal(p.exp.clicked,2);
});
test('A generated report can be recovered when the browser sends no download event; wrong report is not selected',async()=>{
 const pending=fs.readFileSync(path.join(__dirname,'../fixtures/pending.csv'),'utf8');
 const inventory=fs.readFileSync(path.join(__dirname,'../fixtures/inventory.csv'),'utf8');
 const p=portal();p.api.login('dummy','secret');p.api.clickExport('report-1');
 p.create(new Blob([inventory]));p.api.recoverGenerated('report-1');await settle();
 assert.equal(p.api.read(0).state,'wait');
 p.create(new Blob([pending]));p.api.recoverGenerated('report-1');await settle();await settle();
 assert.equal(p.api.read(0).chunk,pending);
});
test('Generated fallback fails closed with multiple matching candidates or an unarmed export',async()=>{
 const pending=fs.readFileSync(path.join(__dirname,'../fixtures/pending.csv'),'utf8');
 const p=portal();p.api.login('dummy','secret');p.api.arm('report-1');
 p.create(new Blob([pending]));p.api.recoverGenerated('report-1');await settle();assert.equal(p.api.read(0).state,'wait');
 p.api.clickExport('report-1');p.create(new Blob([pending]));p.create(new Blob([pending]));p.api.recoverGenerated('report-1');await settle();
 assert.equal(p.api.read(0).state,'wait');assert.equal(p.api.retryExport('report-1').reason,'retry-not-needed');
});
