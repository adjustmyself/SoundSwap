const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  pickFfmpegFolder: () => ipcRenderer.invoke('pick-ffmpeg-folder'),
  pickVideo: () => ipcRenderer.invoke('pick-video'),
  pickAudio: () => ipcRenderer.invoke('pick-audio'),
  merge: (payload) => ipcRenderer.invoke('merge', payload),
  saveAs: (payload) => ipcRenderer.invoke('save-as', payload),
  onProgress: (cb) => ipcRenderer.on('merge-progress', (_e, text) => cb(text)),
});
