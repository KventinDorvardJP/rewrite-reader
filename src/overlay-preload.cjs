const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('publishLookupWord', (word) => {
  if (typeof word === 'string' && word.length <= 256) ipcRenderer.send('lookup-word', word);
});

contextBridge.exposeInMainWorld('publishPopupBounds', (bounds) => {
  ipcRenderer.send('yomitan-popup-bounds', bounds);
});
