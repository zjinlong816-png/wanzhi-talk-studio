const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('review',{load:()=>ipcRenderer.invoke('load-review'),active:()=>ipcRenderer.invoke('review-active')})