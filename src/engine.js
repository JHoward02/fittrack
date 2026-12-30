/* Booth Ledger v0.1: deterministic, read-only import engine. No network requests. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.BoothEngine=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const fail=m=>{throw new Error(m)};
const str=v=>String(v??'').trim();
const textId=v=>str(v).replace(/^'/,'');
const norm=v=>str(v).toLowerCase().replace(/\s+/g,' ');
function csv(text){
  text=String(text).replace(/^\uFEFF/,'');
  let rows=[],row=[],field='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    let c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
    if(c==='\r'&&text[i+1]==='\n')continue;
    if(c===','||c==='\n'||c==='\r'){row.push(field);field='';closed=false;if(c!==','){if(row.some(v=>str(v)))rows.push(row);row=[];}continue;}
    if(c==='"'&&!field&&!closed){quoted=true;continue;}
    if(closed){if(/\s/.test(c))continue;fail('Malformed CSV: text after a quoted field.');}
    if(c==='"')fail('Malformed CSV: unexpected quote.');
    field+=c;
  }
  if(quoted)fail('Malformed CSV: unclosed quoted field.');
  if(field||row.length){row.push(field);if(row.some(v=>str(v)))rows.push(row);}
  if(!rows.length)fail('CSV has no header.');
  return rows;
}
const required={
 inventory:['Product ID','SKU','Name','Category','In stock','Agreed Price','Aged Price','Quantity','Inventory','Consignor %'],
 pending:['Item','Sale#','Agreed','Cost/Split','Aged Price','Discounts','Sold Date','Amount'],
 history:['Item','Sale','Agreed','Cost/Split','Aged Price','Discounts','Paid','Sold','Amount','Check#']
};
function records(text,type){
 const rows=csv(text), headers=rows.shift().map(norm), need=required[type];
 if(!need)fail('Unknown export type.');
 if(new Set(headers.filter(Boolean)).size!==headers.filter(Boolean).length)fail(type+': duplicate headers.');
 const missing=need.filter(k=>!headers.includes(norm(k)));
 if(missing.length)fail(type+': missing fields: '+missing.join(', '));
 return rows.map((row,i)=>{
  // Summary/control rows sometimes omit trailing empty columns; pad only those.
  if(row.length>headers.length&&row.slice(headers.length).some(str))fail(type+' row '+(i+2)+': too many fields.');
  if(row.length<headers.length&&!/total|rent|adjustment/i.test(row[0]||''))fail(type+' row '+(i+2)+': too few fields.');
  const o={_row:i+2};headers.forEach((k,j)=>{if(k)o[k]=str(row[j]);});return o;
 });
}
function money(x,label,optional=false){
 let s=str(x);if(!s){if(optional)return null;fail(label+': missing amount.');}
 let negative=/^\(.*\)$/.test(s);if(negative)s=s.slice(1,-1);
 s=s.replace(/[$,\s]/g,'');
 if(!/^[+-]?\d+(?:\.\d{1,2})?$/.test(s))fail(label+': invalid amount '+str(x));
 let n=Math.round(Number(s)*100)*(negative?-1:1);
 if(!Number.isSafeInteger(n))fail(label+': amount out of range.');
 return n;
}
function percent(x,label){
 let s=str(x);if(!s)return null;
 let pct=s.endsWith('%');s=s.replace(/%$/,'');
 if(!/^\d+(?:\.\d+)?$/.test(s))fail(label+': invalid share.');
 let n=Number(s);if(pct||n>1)n/=100;
 if(n<0||n>1)fail(label+': share out of range.');
 return n;
}
function date(x,label,optional=false){
 let s=str(x);if(!s&&optional)return null;
 let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/),y,mo,d;
 if(m){[,y,mo,d]=m;}else{m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/);if(!m)fail(label+': invalid date '+s);[,mo,d,y]=m;}
 let dt=new Date(Date.UTC(+y,+mo-1,+d));if(dt.getUTCFullYear()!==+y||dt.getUTCMonth()+1!==+mo||dt.getUTCDate()!==+d)fail(label+': invalid calendar date.');
 return dt.toISOString().slice(0,10);
}
function quantity(x,label){let s=str(x);if(!/^\d+$/.test(s))fail(label+': invalid quantity.');let n=Number(s);if(!Number.isSafeInteger(n))fail(label+': quantity out of range.');return n;}
function discount(s,label){s=str(s);if(!s||s==='0'||s==='0.00'||s==='$0.00'||s==='-')return 0;let m=s.match(/^Sale\s*:\s*(.+)$/i);let n=money(m?m[1]:s,label);if(n<0)fail(label+': negative discount.');return n;}
const sum=(xs,fn)=>xs.reduce((a,x)=>a+fn(x),0);
const dayDiff=(a,b)=>Math.floor((Date.parse(a)-Date.parse(b))/86400000);
function inventory(text,warnings){
 let seen=new Set();
 return records(text,'inventory').map(r=>{
 const l='Inventory row '+r._row;let id=textId(r['product id']),sku=textId(r.sku);if(!id||seen.has(id)||['__proto__','constructor','prototype'].includes(id))fail(l+': missing, unsafe or duplicate Product ID.');seen.add(id);
 if(!r.name)fail(l+': missing item name.');
 let status=r.inventory, active=norm(status)==='in stock';if(!status)fail(l+': missing status.');
 let units=quantity(r.quantity,l),agreed=money(r['agreed price'],l,true),aged=money(r['aged price'],l,true),since=date(r['in stock'],l,true);
 if(active&&(!since||aged===null&&agreed===null))warnings.push(l+': incomplete age or price data.');
 
 return {id,sku,name:r.name,category:r.category||'Uncategorized',status,active,units,agreed,aged,since,share:percent(r['consignor %'],l)};
 });
}
function resolveItem(name,inv,paid){
 let exact=inv.filter(x=>norm(x.name)===norm(name));
 if(paid){
  let cut=name.lastIndexOf(' - ');
  if(cut>=0){let n=name.slice(0,cut),s=textId(name.slice(cut+3));let matches=inv.filter(x=>x.sku===s);
   if(matches.length===1)return {name:n,sku:s,id:matches[0].id,category:matches[0].category,share:matches[0].share,match:'SKU'};
   // History suffix is normally a SKU. Preserve it, but never assume item-level cost link.
   return {name:n,sku:s,id:null,category:'Uncategorized',share:null,match:'History SKU unlinked'};
  }
 }
 if(exact.length===1)return {name,sku:exact[0].sku,id:exact[0].id,category:exact[0].category,share:exact[0].share,match:'Exact name'};
 return {name,sku:null,id:null,category:'Uncategorized',share:null,match:exact.length?'Ambiguous name':'Unlinked'};
}
function sales(text,inv,type,warnings){
 let paid=type==='history', lines=[], adjustments=[], controls=[], grand=null;
 for(const r of records(text,type)){
  let label=type+' row '+r._row, item=r.item, t=textId(paid?r.sale:r['sale#']);
  if(paid&&/^total paid\s*:?$/i.test(item)){if(grand!==null)fail(label+': duplicate grand total.');grand=money(r.sale||r.amount,label);continue;}
  if(paid&&/^total for payout/i.test(item)){
   let day=date(r.paid||r.sold,label,true);if(!day){let m=item.match(/\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2}/);if(m)day=date(m[0],label);}
   if(!day)fail(label+': payout total missing date.');
   controls.push({day,check:textId(r['check#']),amount:money(r.amount,label)});continue;
  }
  if(paid&&!/^\d+$/.test(t)&&/rent|adjustment/i.test(item)){
   let amount=money(r.amount||r.sold,label);if(r.sold&&r.amount&&r.amount!==r.sold){let soldAdjustment=money(r.sold,label);if(amount===0)amount=soldAdjustment;else if(amount!==soldAdjustment)fail(label+': conflicting adjustment amounts.');}let day=date(r.paid,label);
   if(amount>=0||!/rent/i.test(item))fail(label+': unsupported non-rent or nonnegative adjustment; review export.');
   adjustments.push({day,check:textId(r['check#']),amount,description:item});continue;
  }
  if(!item||!/^\d+$/.test(t))fail(label+': unrecognized row or non-numeric sale ID.');
  let match=resolveItem(item,inv,paid);
  let aged=money(r['aged price'],label),disc=discount(r.discounts,label),gross=aged-disc,vendor=money(r.amount,label);
  if(gross<0||vendor<0||vendor>gross)fail(label+': unsupported return, negative sale or vendor amount above gross.');
  if(match.share!==null&&Math.abs(Math.round(gross*match.share)-vendor)>1)warnings.push(label+': current inventory share differs from recorded sale; held actual vendor amount.');
  if(!match.id)warnings.push(label+': '+match.match+'; cost/category unresolved.');
  lines.push({...match,transaction:t,sold:date(paid?r.sold:r['sold date'],label),paid:paid?date(r.paid,label):null,check:paid?textId(r['check#']):'',agreed:money(r.agreed,label,true),aged,discount:disc,gross,vendor,fee:gross-vendor});
 }
 if(paid){
  let combined=[...lines.map(x=>({day:x.paid,check:x.check,amount:x.vendor})),...adjustments];
  for(let c of controls){let same=controls.filter(k=>k.day===c.day);if(same.length>1&&!c.check)fail('Multiple payout totals on '+c.day+' without check number; cannot reconcile.');let actual=sum(combined.filter(x=>x.day===c.day&&(!c.check||x.check===c.check)),x=>x.amount);if(actual!==c.amount)fail('Payout subtotal mismatch for '+c.day+'. Expected '+c.amount+' cents, found '+actual+'.');}
  if(grand!==null&&grand!==sum(combined,x=>x.amount))fail('Payout grand total does not reconcile.');
  if(!controls.length||grand===null)warnings.push('Payout history is missing some control totals: reported payments are not fully verified.');
  if(controls.length&&combined.some(x=>!controls.some(c=>c.day===x.day&&(!c.check||c.check===x.check))))warnings.push('Some payout entries lack batch control totals.');
 }
 return {lines,adjustments,controls,grand};
}
function normalize(bundle){
 let {inventory:invText,pending:pendingText,history:historyText,asOf}=bundle;
 if(!invText||!pendingText||!historyText)fail('Upload all three full exports, including header-only CSVs for empty sections.');
 asOf=date(asOf,'Snapshot date');
 const warnings=[],inv=inventory(invText,warnings),pending=sales(pendingText,inv,'pending',warnings),hist=sales(historyText,inv,'history',warnings);
 function key(x){return [x.transaction,norm(x.name),x.sold,x.gross,x.vendor].join('|');}
 let histKeys=new Set(hist.lines.map(key));
 if(pending.lines.some(x=>histKeys.has(key(x))))fail('Pending and paid exports overlap. Export both again at the same time to avoid double counting.');
 for(const x of [...pending.lines,...hist.lines])if(x.sold>asOf||x.paid&&x.paid>asOf)fail('Sales contain dates later than the selected snapshot date.');
 if(inv.some(x=>x.since&&x.since>asOf)||hist.adjustments.some(x=>x.day>asOf))fail('Inventory or adjustments contain dates later than the selected snapshot date.');
 return {schema:1,source:bundle.source||'csv',asOf,inventory:inv,sales:[...hist.lines,...pending.lines],adjustments:hist.adjustments,controls:hist.controls,grand:hist.grand,warnings,importedAt:new Date().toISOString()};
}
function metrics(snap,period='all',costs={},expenses={}){
 if(!snap)return null;
 const match=d=>period==='all'||d.slice(0,7)===period;
 let sold=snap.sales.filter(x=>match(x.sold)),paid=snap.sales.filter(x=>x.paid&&match(x.paid)),pending=snap.sales.filter(x=>!x.paid&&match(x.sold)),active=snap.inventory.filter(x=>x.active&&x.units>0);
 let aged=active.filter(x=>x.since&&dayDiff(snap.asOf,x.since)>180);
 let known=sold.filter(x=>x.id&&Number.isSafeInteger(costs[x.id])&&costs[x.id]>=0);
 let rent=snap.adjustments.filter(x=>match(x.day)),other=Object.entries(expenses).filter(([k,v])=>match(k)&&Number.isSafeInteger(v)&&v>=0).reduce((a,[,v])=>a+v,0);
 let recordedRent=-sum(rent,x=>x.amount);
 let vendor=sum(sold,x=>x.vendor),knownCost=sum(known,x=>costs[x.id]),unknown=sold.length-known.length;
 // Sales by sale date, rent by payout date: stated period basis; not statutory accrual profit.
 let categories=Object.create(null);for(let x of sold){let c=categories[x.category]??={gross:0,vendor:0,count:0};c.gross+=x.gross;c.vendor+=x.vendor;c.count++;}
 let months=Object.create(null);for(let x of snap.sales){let m=x.sold.slice(0,7);months[m]??={gross:0,vendor:0};months[m].gross+=x.gross;months[m].vendor+=x.vendor;}
 return {gross:sum(sold,x=>x.gross),vendor,fees:sum(sold,x=>x.fee),soldCount:sold.length,pending:sum(pending,x=>x.vendor),paidNet:sum(paid,x=>x.vendor)+sum(rent,x=>x.amount),rent:recordedRent,other,knownCost,unknown,knownCount:known.length,afterRecordedCosts:vendor-recordedRent-other-knownCost,active:active.length,units:sum(active,x=>x.units),retail:sum(active,x=>(x.aged??x.agreed??0)*x.units),oldUnits:sum(aged,x=>x.units),oldValue:sum(aged,x=>(x.aged??x.agreed??0)*x.units),categories,months};
}
class CsvSource{async fetchBundle(files,asOf){return {source:'csv',asOf,inventory:await files.inventory.text(),pending:await files.pending.text(),history:await files.history.text()};}}
class RicochetSource{
 constructor(bridge=null){this.bridge=bridge;this.status=bridge?'desktop-connector':'disabled';}
 async fetchBundle(credentials){if(!this.bridge)fail('Ricochet automatic connection is disabled in this app mode.');const result=await this.bridge.sync(credentials);if(result?.error)fail(result.error);if(!result?.bundle||!result.accountKey)fail('The desktop connector returned an invalid response.');return result;}
}
// In-process test provider. Fictional vendor exports only; no real Ricochet origin or credentials.
class SandboxSource{
 constructor(snapshots,state={}){
  if(!Array.isArray(snapshots)||snapshots.length<1)fail('Sandbox needs fixture snapshots.');
  this.snapshots=snapshots;
  this.state={status:['disconnected','connected','expired'].includes(state.status)?state.status:'disconnected',next:Number.isInteger(state.next)&&state.next>=0?Math.min(state.next,snapshots.length-1):0,lastSync:state.lastSync||null,lastError:state.lastError||null};
 }
 async connect(){
  this.state.status='connected';this.state.lastError=null;
  return {provider:'Ricochet Go sandbox',vendor:'Fictional test booth',scope:'read-only test exports'};
 }
 disconnect(){this.state.status='disconnected';this.state.lastError=null;}
 expire(){if(this.state.status!=='connected')fail('Connect the test account first.');this.state.status='expired';this.state.lastError='Test authorization expired. Reconnect to resume syncing.';}
 async fetchBundle({invalid=false}={}){
  if(this.state.status!=='connected'){this.state.lastError='Test account is not connected. Reconnect to continue.';fail(this.state.lastError);}
  let fixture=this.snapshots[this.state.next];
  return {...fixture,source:'sandbox',...(invalid?{history:fixture.history.replace(/Total Paid:[^\n]*/i,'Total Paid:,999999.99,,,,,,,,')}: {})};
 }
 accept(){this.state.lastSync=new Date().toISOString();this.state.next=Math.min(this.state.next+1,this.snapshots.length-1);this.state.lastError=null;}
 reject(err){this.state.lastError=String(err?.message||err);}
 async sync(options={}){try{let raw=await this.fetchBundle(options);let snap=normalize(raw);this.accept();return snap;}catch(err){this.reject(err);throw err;}}
}
return {csv,records,money,date,normalize,metrics,dayDiff,CsvSource,RicochetSource,SandboxSource,required};
});
