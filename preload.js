const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('sonidin', {
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  pickFiles: () => ipcRenderer.invoke('pick-files'),
  scanPaths: paths => ipcRenderer.invoke('scan-paths', paths),
  pathFor: file => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  openShow: () => ipcRenderer.invoke('open-show'),
  saveShow: json => ipcRenderer.invoke('save-show', json),
  loadState: () => ipcRenderer.invoke('state-load'),
  saveState: json => ipcRenderer.send('state-save', json),
  netInfo: () => ipcRenderer.invoke('net-info'),
  publish: state => ipcRenderer.send('state', state),
  tick: t => ipcRenderer.send('tick', t),
  onCommand: cb => ipcRenderer.on('remote-cmd', (_e, m) => cb(m)),
  onClients: cb => ipcRenderer.on('clients', (_e, n) => cb(n))
});
