// Gleiche Schnittstelle wie im GTK-Fenster: window.webkit.messageHandlers.medina.postMessage(text)
// (die Oberfläche meldet darüber die Ansichtsgröße, siehe public/js/controls.js)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('webkit', {
  messageHandlers: {
    medina: { postMessage: (msg) => ipcRenderer.send('medina:message', String(msg)) },
  },
});
