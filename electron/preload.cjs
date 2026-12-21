const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('madrasatiDesktop', {
  signInWithGoogle: () => ipcRenderer.invoke('auth:google-sign-in'),
});
