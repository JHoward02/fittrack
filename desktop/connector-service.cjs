'use strict';
const crypto=require('node:crypto');
const {retrieve,input,ConnectorError,MAX_EXPORT}=require('./ricochet-connector.cjs');
const E=require('../src/engine.js');
function createConnectorService({enabled=false,connector=retrieve}={}){
 let syncing=false;
 return {
  status:()=>({enabled}),
  async sync(raw){
   if(!enabled)return {error:'Live connection is disabled.'};
   if(syncing)return {error:'A sync is already running.'};
   let credentials;
   try{credentials=input(raw);}catch(err){return {error:err.message};}
   syncing=true;
   try{
    const bundle=await connector(credentials);
    if(!bundle||['inventory','pending','history'].some(k=>typeof bundle[k]!=='string'||Buffer.byteLength(bundle[k])>MAX_EXPORT))throw new ConnectorError('Invalid export bundle.');
    const safeBundle={source:'ricochet',asOf:bundle.asOf,inventory:bundle.inventory,pending:bundle.pending,history:bundle.history};
    try{E.normalize(safeBundle);}catch{throw new ConnectorError('The export bundle failed validation; existing records are unchanged.');}
    // Local account binding prevents silently combining a different vendor account with old cost records.
    const accountKey=crypto.createHash('sha256').update(credentials.mall+'\0'+credentials.username).digest('hex');
    return {bundle:safeBundle,accountKey};
   }catch(err){return {error:err instanceof ConnectorError?err.message:'Ricochet sync failed. Existing records are unchanged.'};}
   finally{credentials.password='';if(raw&&typeof raw==='object')raw.password='';syncing=false;}
  }
 };
}
module.exports={createConnectorService};
