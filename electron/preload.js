const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  initializeVectorStore: (config) => ipcRenderer.invoke('initializeVectorStore', config),
  addDocumentToVectorStore: (docs) => ipcRenderer.invoke('addDocumentToVectorStore', docs),
  performRAG: (query, k) => ipcRenderer.invoke('performRAG', query, k),
  saveVectorStore: () => ipcRenderer.invoke('saveVectorStore'),
  loadVectorStore: (config) => ipcRenderer.invoke('loadVectorStore', config),
  deleteSavedIndex: () => ipcRenderer.invoke('deleteSavedIndex'),
  // Add the new method for removing documents
  removeDocumentsFromVectorStore: (noteId) => ipcRenderer.invoke('removeDocumentsFromVectorStore', noteId)
});

window.addEventListener('DOMContentLoaded', () => {
  const replaceText = (selector, text) => {
    const element = document.getElementById(selector)
    if (element) element.innerText = text
  }

  for (const dependency of ['chrome', 'node', 'electron']) {
    replaceText(`${dependency}-version`, process.versions[dependency])
  }
})
