'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('boothConnector',Object.freeze({
 status:()=>ipcRenderer.invoke('booth:connector-status'),
 sync:({mall,username,password})=>ipcRenderer.invoke('booth:connector-sync',{mall,username,password})
}));
