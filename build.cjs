const fs=require('node:fs'),path=require('node:path');
const base=__dirname;const read=p=>fs.readFileSync(path.join(base,p),'utf8');
const fixtures=Object.fromEntries(['inventory','pending','history'].map(k=>[k,read('fixtures/'+k+'.csv')]));
const next=Object.fromEntries(['inventory','pending','history'].map(k=>[k,read('fixtures/'+k+'-next.csv')]));
let html=read('src/ui.html').replace('/* ENGINE */',()=>read('src/engine.js').replace(/<\/script/gi,'<\\/script')).replace('/* FIXTURES */',()=> 'const DEMO='+JSON.stringify(fixtures).replace(/</g,'\\u003c')+';const SANDBOX_NEXT='+JSON.stringify(next).replace(/</g,'\\u003c')+';').replace('/* UI */',()=>read('src/ui.js').replace(/<\/script/gi,'<\\/script'));
fs.mkdirSync(path.join(base,'dist'),{recursive:true});fs.writeFileSync(path.join(base,'dist/Booth_Ledger.html'),html);
console.log('Built',path.join(base,'dist/Booth_Ledger.html'));

const assetDir=path.join(base,'android/app/src/main/assets');
if(fs.existsSync(path.join(assetDir,'android-bridge.js'))){const androidHtml=html.replace('<script>',()=>'<script>'+read('android/app/src/main/assets/android-bridge.js').replace(/<\/script/gi,'<\\/script')+'</script><script>');fs.writeFileSync(path.join(assetDir,'index.html'),androidHtml);console.log('Built Android dashboard asset');}
