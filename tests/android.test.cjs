'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const asset=n=>fs.readFileSync(path.join(__dirname,'../android/app/src/main/assets',n),'utf8');
function mockElement(name='',attrs={}) {
 return {innerText:name,textContent:name,children:[],disabled:false,value:'',clicked:0,
  getAttribute:k=>attrs[k]||null,getBoundingClientRect:()=>({width:20,height:20}),click(){this.clicked++;},dispatchEvent(){}};
}
function portal({ambiguous=false,action=null,formAction=null}={}){
 const user=mockElement(),pass=mockElement(),login=mockElement('Sign in'),inv=mockElement('Inventory'),more=mockElement('More'),exp=mockElement('Export'),payout=mockElement('Payout'),history=mockElement('Payout History');
 if(action!==null){user.form=pass.form=login.form={action};}
 if(formAction!==null)login.getAttribute=k=>k==='formaction'?formAction:null;
 let buttons=[login],capturer;
 const mockDocument={
  querySelectorAll(selector){
   if(selector==='label')return [];
   if(selector==='input[autocomplete="username"]')return [user];
   if(selector==='input[type="password"]')return [pass];
   if(selector.startsWith('button,a,'))return buttons;
   return [];
  },addEventListener(_name,fn){capturer=fn;}
 };
 function Input(){}Object.defineProperty(Input.prototype,'value',{set(v){this.value=v;}});
 login.click=()=>{login.clicked++;buttons=[inv,more,exp,payout,history];if(ambiguous)buttons.push(mockElement('Inventory'));};
 const window={},blob=new Blob(['Item,Amount\nExample,12.00\n'],{type:'text/csv'});
 const ctx=vm.createContext({window,document:mockDocument,getComputedStyle:()=>({display:'block',visibility:'visible'}),HTMLInputElement:Input,Event:function(){},URL,location:{origin:'https://examplemall.ricoconsign.com'},fetch:async()=>({blob:async()=>blob})});
 vm.runInContext(asset('portal.js'),ctx);
 return {api:window.__boothPortal,user,pass,login,inv,more,exp,payout,history,window,trigger:()=>capturer({target:{closest:()=>({href:'blob:https://examplemall.ricoconsign.com/id',download:'inventory.csv'})}})};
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
test('Android portal captures a same-origin blob CSV through a normal link click',async()=>{
 const p=portal();p.api.arm();p.trigger();await new Promise(resolve=>setImmediate(resolve));
 const data=p.api.read(0);assert.equal(data.state,'part');assert.equal(data.done,true);assert.match(data.chunk,/Example,12.00/);
 p.api.arm();p.api.blob('blob:https://unrelated.invalid/id','data.csv','text/csv');assert.equal(p.api.read(0).state,'wait');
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
