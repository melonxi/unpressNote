const { contextBridge, ipcRenderer } = require('electron');

const electronAPI = {
  initializeVectorStores: (config) => ipcRenderer.invoke('initializeVectorStores', config),
  addDocumentToVectorStore: (docs) => ipcRenderer.invoke('addDocumentToVectorStore', docs),
  removeDocumentsFromVectorStore: (noteId) => ipcRenderer.invoke('removeDocumentsFromVectorStore', noteId),
  performRAG: (query, k) => ipcRenderer.invoke('performRAG', query, k),
  deleteSavedIndex: () => ipcRenderer.invoke('deleteSavedIndex'),

  addNoteToVectorStore: (noteId, summary) => ipcRenderer.invoke('addNoteToVectorStore', noteId, summary),
  removeNoteFromVectorStore: (noteId) => ipcRenderer.invoke('removeNoteFromVectorStore', noteId),
  updateNoteToVectorStore: (noteId, newSummary) => ipcRenderer.invoke('updateNoteToVectorStore', noteId, newSummary),
  searchSimilarNotes: (query, k) => ipcRenderer.invoke('searchSimilarNotes', query, k),
  hasNoteInVectorStore: (noteId) => ipcRenderer.invoke('hasNoteInVectorStore', noteId),

  addChatToVectorStore: (chatId, summary) => ipcRenderer.invoke('addChatToVectorStore', chatId, summary),
  removeChatFromVectorStore: (chatId) => ipcRenderer.invoke('removeChatFromVectorStore', chatId),
  updateChatToVectorStore: (chatId, newSummary) => ipcRenderer.invoke('updateChatToVectorStore', chatId, newSummary),
  searchSimilarChats: (query, k) => ipcRenderer.invoke('searchSimilarChats', query, k),
  hasChatInVectorStore: (chatId) => ipcRenderer.invoke('hasChatInVectorStore', chatId),
  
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
