'use strict';
const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
const {createConnectorService}=require('./connector-service.cjs');
// Explicit private development opt-in; disabled for ordinary app launches and all packaged builds.
const enabled=!app.isPackaged&&process.argv.includes('--enable-live');
const service=createConnectorService({enabled});
let win;
function authorized(event){return win&&!win.isDestroyed()&&event.sender===win.webContents&&event.senderFrame===win.webContents.mainFrame;}
ipcMain.handle('booth:connector-status',event=>authorized(event)?service.status():{enabled:false});
ipcMain.handle('booth:connector-sync',(event,raw)=>authorized(event)?service.sync(raw):{error:'Connector unavailable.'});
function createWindow(){
 win=new BrowserWindow({width:1280,height:850,minWidth:420,minHeight:600,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',event=>event.preventDefault());
 win.webContents.on('will-frame-navigate',event=>event.preventDefault());
 win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
 win.loadFile(path.join(__dirname,'../dist/Booth_Ledger.html'));
 win.on('closed',()=>{win=null;});
}
app.whenReady().then(()=>{createWindow();app.on('activate',()=>{if(!win)createWindow();});});
app.on('window-all-closed',()=>app.quit());
