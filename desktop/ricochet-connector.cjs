'use strict';
const E=require('../src/engine.js');
const MAX_EXPORT=20*1024*1024;
class ConnectorError extends Error {constructor(message){super(message);this.name='ConnectorError';}}
function input(raw){
 if(!raw||typeof raw!=='object')throw new ConnectorError('Enter a mall, username, and password.');
 const {mall,username,password}=raw;
 if(typeof mall!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(mall))throw new ConnectorError('Enter only the mall subdomain (letters, numbers, hyphens).');
 if(typeof username!=='string'||!username.trim()||username.length>254||typeof password!=='string'||!password||password.length>1024)throw new ConnectorError('Enter a valid username and password.');
 return {mall,username:username.trim(),password};
}
function pacificDate(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function sameOrigin(page,origin){if(new URL(page.url()).origin!==origin)throw new ConnectorError('The portal redirected outside the expected mall address. Sync stopped.');}
async function visible(candidates,description,timeout=15000){
 const until=Date.now()+timeout;
 do{
  for(const locator of candidates){
   const matches=await locator.count();
   let active=[];
   for(let i=0;i<matches;i++){const item=locator.nth(i);if(await item.isVisible())active.push(item);}
   if(active.length===1)return active[0];
  }
  await new Promise(resolve=>setTimeout(resolve,150));
 }while(Date.now()<until);
 throw new ConnectorError('Could not locate an unambiguous '+description+'. The portal layout or available access may differ.');
}
function menu(page,name){return [page.getByRole('link',{name,exact:true}),page.getByRole('button',{name,exact:true}),page.getByRole('menuitem',{name,exact:true}),page.getByText(name,{exact:true})];}
async function clickMenu(page,origin,name){sameOrigin(page,origin);const item=await visible(menu(page,name),name+' control');await item.click();sameOrigin(page,origin);}
async function readDownload(d){
 const fname=d.suggestedFilename();
 if(!/\.csv$/i.test(fname))throw new ConnectorError('A portal export did not have a CSV filename.');
 const stream=await d.createReadStream();if(!stream)throw new ConnectorError('The portal download could not be read.');
 let chunks=[],length=0;for await(const chunk of stream){length+=chunk.length;if(length>MAX_EXPORT){stream.destroy();throw new ConnectorError('A portal export exceeded 20 MB.');}chunks.push(chunk);}
 return Buffer.concat(chunks).toString('utf8');
}
async function download(page,origin){
 sameOrigin(page,origin);const button=await visible(menu(page,'Export'),'Export control');
 const [d]=await Promise.all([page.waitForEvent('download',{timeout:30000}),button.click()]);
 sameOrigin(page,origin);return readDownload(d);
}
// Direct vendor UI implementation. Driver injection is for local automated tests only.
async function retrieve(raw,{launch,now=pacificDate}={}){
 const {mall,username,password}=input(raw),origin='https://'+mall+'.ricoconsign.com';
 let browser,context,stage='start browser';
 try{
  if(!launch){let chromium;try{({chromium}=require('playwright'));}catch{throw new ConnectorError('Install Playwright and Chromium using the instructions in README.md.');}
   launch=()=>chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  }
  browser=await launch();
  context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});
  context.setDefaultTimeout(15000);
  // Keep this connector scoped to the selected mall. Do not send credentials to redirected sites.
  await context.route('**/*',route=>{try{if(new URL(route.request().url()).origin===origin)return route.continue();}catch{}return route.abort();});
  const page=await context.newPage();stage='open login';
  await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:30000});sameOrigin(page,origin);
  stage='find login form';
  const userField=await visible([page.getByLabel(/^(email( address)?|user\s*name|login)$/i),page.locator('input[autocomplete="username"]'),page.locator('input[type="email"]'),page.locator('input[name="username"],input[name="email"]')],'username field');
  const passField=await visible([page.getByLabel(/^password$/i),page.locator('input[type="password"]')],'password field');
  const submit=await visible([page.getByRole('button',{name:/^(log\s*in|sign\s*in)$/i}),page.locator('button[type="submit"],input[type="submit"]')],'login submit control');
  sameOrigin(page,origin);stage='sign in';await userField.fill(username);await passField.fill(password);await submit.click();
  // Success uses the normal vendor Inventory link/button. Challenges, invalid credentials and layout changes stop here.
  try{await clickMenu(page,origin,'Inventory');}catch{throw new ConnectorError('Could not reach vendor Inventory after sign-in. Check the login, vendor privileges, or any verification step; no export was imported.');}
  stage='inventory export';await clickMenu(page,origin,'More');const inventory=await download(page,origin);
  stage='pending payout export';await clickMenu(page,origin,'Payout');const pending=await download(page,origin);
  stage='payout history export';await clickMenu(page,origin,'Payout History');const history=await download(page,origin);
  stage='validate exports';const bundle={source:'ricochet',asOf:now(),inventory,pending,history};
  try{E.normalize(bundle);}catch{throw new ConnectorError('Ricochet returned an incomplete or unsupported export set. Nothing was imported; manual CSV import remains available.');}
  return bundle;
 }catch(err){if(err instanceof ConnectorError)throw err;throw new ConnectorError('Ricochet sync could not '+stage+'. Check the local browser installation or vendor portal, then try again.');}
 finally{if(context)try{await context.close();}catch{}if(browser)try{await browser.close();}catch{}}
}
module.exports={retrieve,input,ConnectorError,MAX_EXPORT};
