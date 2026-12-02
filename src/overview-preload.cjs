const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('readOverview', selectedId => ipcRenderer.invoke('reading-overview', selectedId));
