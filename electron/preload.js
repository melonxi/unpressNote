const { contextBridge, ipcRenderer } = require('electron');

const electronAPI = {
  initializeVectorStores: (config) => ipcRenderer.invoke('initializeVectorStores', config),
  addDocumentToVectorStore: (docs) => ipcRenderer.invoke('addDocumentToVectorStore', docs),
  performRAG: (query, k) => ipcRenderer.invoke('performRAG', query, k),
  saveVectorStore: () => ipcRenderer.invoke('saveVectorStore'),
  loadVectorStore: (config) => ipcRenderer.invoke('loadVectorStore', config),
  deleteSavedIndex: () => ipcRenderer.invoke('deleteSavedIndex'),
  removeDocumentsFromVectorStore: (noteId) => ipcRenderer.invoke('removeDocumentsFromVectorStore', noteId),
  addNoteToVectorStore: (noteId, summary) => ipcRenderer.invoke('addNoteToVectorStore', noteId, summary),
  addChatToVectorStore: (chatId, summary) => ipcRenderer.invoke('addChatToVectorStore', chatId, summary),
  searchSimilarNotes: (query, k) => ipcRenderer.invoke('searchSimilarNotes', query, k),
  searchSimilarChats: (query, k) => ipcRenderer.invoke('searchSimilarChats', query, k),
  removeNoteFromVectorStore: (noteId) => ipcRenderer.invoke('removeNoteFromVectorStore', noteId),
  clipWebContent: (url) => ipcRenderer.invoke('clip-web-content', url),
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

window.addEventListener('DOMContentLoaded', () => {
  const replaceText = (selector, text) => {
    const element = document.getElementById(selector)
    if (element) element.innerText = text
  }

  for (const dependency of ['chrome', 'node', 'electron']) {
    replaceText(`${dependency}-version`, process.versions[dependency])
  }
});
