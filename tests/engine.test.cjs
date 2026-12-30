const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),E=require('../src/engine');
const fixture=k=>fs.readFileSync(path.join(__dirname,'../fixtures',k+'.csv'),'utf8');
const bundle=()=>({asOf:'2026-12-29',inventory:fixture('inventory'),pending:fixture('pending'),history:fixture('history')});
test('CSV quoted data, escaped quotes, newlines and BOM',()=>assert.deepEqual(E.csv('\uFEFFa,b\r\n"one, two","She said ""hi""\nagain"\r\n'),[['a','b'],['one, two','She said "hi"\nagain']]));
test('broken quote rejected',()=>assert.throws(()=>E.csv('a,b\n"bad,1'),/unclosed/));
test('canonical snapshot reconciles and keeps repeated transaction IDs',()=>{let s=E.normalize(bundle());assert.equal(s.inventory[0].id,'0001');assert.equal(s.sales.length,4);assert.equal(s.sales.filter(x=>x.transaction==='101').length,2);assert.equal(s.grand,3080);assert.equal(s.inventory.filter(x=>x.active).length,4);assert.equal(s.sales[0].sku,'00002');let m=E.metrics(s);assert.deepEqual([m.gross,m.vendor,m.pending,m.paidNet,m.rent,m.retail,m.oldUnits,m.unknown],[11300,9605,5525,3080,1000,24800,2,4]);});
test('pending to paid transition on whole replacement',()=>{let b=bundle();let s=E.normalize(b);b.pending=b.pending.split('\n').filter(x=>!x.startsWith('Framed landscape')).join('\n');b.history=b.history.replace('Rent adjustment','Framed landscape - 00006,101,55,85%,55,Sale: 5.00,12/29/2026,12/28/2026,42.50,205\nTotal for payout,,,,,,12/29/2026,,42.50,205\nRent adjustment').replace('Total Paid:,30.80','Total Paid:,73.30');let next=E.normalize(b);assert.equal(s.sales.length,next.sales.length);assert.equal(E.metrics(next).pending,1275);assert.equal(E.metrics(next).paidNet,7330);});
test('mismatched grand total rejected',()=>{let b=bundle();b.history=b.history.replace('Total Paid:,30.80','Total Paid:,999.00');assert.throws(()=>E.normalize(b),/grand total/);});
test('mismatched payout batch rejected',()=>{let b=bundle();b.history=b.history.replace('12/26/2026,,30.80,204','12/26/2026,,30.81,204');assert.throws(()=>E.normalize(b),/subtotal mismatch/);});
test('overlapping pending and paid lines rejected',()=>{let b=bundle();b.pending+='Ceramic blue vase,99,28,85%,28,,12/12/2026,23.80\n';assert.throws(()=>E.normalize(b),/overlap/);});
test('wrong file/missing fields rejected',()=>{let b=bundle();b.pending=b.inventory;assert.throws(()=>E.normalize(b),/missing fields/);});
test('duplicate product identity rejected',()=>{let b=bundle(),line=b.inventory.split('\n')[1];b.inventory+=line+'\n';assert.throws(()=>E.normalize(b),/duplicate Product/);});
test('ambiguous pending item never guessed',()=>{let b=bundle();b.inventory+=b.inventory.split('\n').find(x=>x.startsWith('0006,')).replace('0006,00006','9999,09999')+'\n';let s=E.normalize(b);let line=s.sales.find(x=>x.name==='Framed landscape');assert.equal(line.id,null);assert.equal(line.match,'Ambiguous name');});
test('missing costs stay unknown; recorded costs and expense reduce remaining',()=>{let m=E.metrics(E.normalize(bundle()),'2026-12',{'0002':900,'0003':400},{'2026-12':500});assert.equal(m.unknown,2);assert.equal(m.knownCost,1300);assert.equal(m.afterRecordedCosts,6805);});
test('invalid date and future records rejected',()=>{assert.throws(()=>E.date('02/30/2026','test'),/invalid calendar/);let b=bundle();b.asOf='2026-12-20';assert.throws(()=>E.normalize(b),/later than/);});
test('approved integration is not active and cannot fetch',async()=>await assert.rejects(new E.RicochetSource().fetchBundle(),/disabled/));
test('CSV adapter resolves local files',async()=>{let b=bundle(),files=Object.fromEntries(['inventory','history','pending'].map(k=>[k,{text:async()=>b[k]}]));let raw=await new E.CsvSource().fetchBundle(files,b.asOf);assert.equal(E.normalize(raw).sales.length,4);});
test('file content cannot poison category object',()=>{let b=bundle();b.inventory=b.inventory.replace('Ceramic blue vase",Decor','Ceramic blue vase",__proto__');let s=E.normalize(b);assert.equal(E.metrics(s).categories['__proto__'].gross,2800);});
const sandboxFixtures=()=>[bundle(),{asOf:'2026-12-30',inventory:fixture('inventory-next'),pending:fixture('pending-next'),history:fixture('history-next')}];
test('sandbox refuses disconnected, connects and imports baseline',async()=>{
 const s=new E.SandboxSource(sandboxFixtures());await assert.rejects(s.sync(),/not connected/);
 const account=await s.connect();assert.equal(account.scope,'read-only test exports');
 const snap=await s.sync();assert.equal(snap.source,'sandbox');assert.equal(E.metrics(snap).gross,11300);assert.equal(s.state.next,1);assert.ok(s.state.lastSync);
});
test('sandbox refresh moves paid sale, adds new sale and is idempotent',async()=>{
 const s=new E.SandboxSource(sandboxFixtures());await s.connect();await s.sync();
 let next=await s.sync(),m=E.metrics(next);assert.deepEqual([m.gross,m.pending,m.paidNet,m.soldCount],[15800,5100,7330,5]);
 assert.equal(next.sales.filter(x=>x.name==='Framed landscape').length,1);
 let same=await s.sync();assert.deepEqual(same.sales,next.sales);assert.deepEqual(E.metrics(same),m);
});
test('sandbox invalid response leaves sync cursor and last success unchanged',async()=>{
 const s=new E.SandboxSource(sandboxFixtures());await s.connect();await s.sync();
 const prev={...s.state};await assert.rejects(s.sync({invalid:true}),/grand total/);
 assert.equal(s.state.next,prev.next);assert.equal(s.state.lastSync,prev.lastSync);assert.match(s.state.lastError,/grand total/);assert.equal(E.metrics(await s.sync()).gross,15800);
});
test('sandbox expires, can reauthorize and disconnect; live adapter still disabled',async()=>{
 const s=new E.SandboxSource(sandboxFixtures());await s.connect();await s.sync();s.expire();assert.equal(s.state.status,'expired');
 await assert.rejects(s.sync(),/not connected/);await s.connect();assert.equal(E.metrics(await s.sync()).gross,15800);
 s.disconnect();assert.equal(s.state.status,'disconnected');await assert.rejects(s.sync(),/not connected/);
 await assert.rejects(new E.RicochetSource().fetchBundle(),/disabled/);
});
test('sandbox restore uses version cursor and status',async()=>{
 const s=new E.SandboxSource(sandboxFixtures());await s.connect();await s.sync();
 const restored=new E.SandboxSource(sandboxFixtures(),JSON.parse(JSON.stringify(s.state)));
 assert.equal(restored.state.status,'connected');assert.equal(E.metrics(await restored.sync()).gross,15800);
});
