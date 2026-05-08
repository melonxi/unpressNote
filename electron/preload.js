const { contextBridge, ipcRenderer } = require('electron');

const electronAPI = {
  initializeVectorStores: (config) => ipcRenderer.invoke('initializeVectorStores', config),
  
  addDocumentToVectorStore: (docs) => ipcRenderer.invoke('addDocumentToVectorStore', docs),
  addDocumentToVectorStoreCached: (docs) => ipcRenderer.invoke('addDocumentToVectorStoreCached', docs),
  removeDocumentsFromVectorStore: (noteId) => ipcRenderer.invoke('removeDocumentsFromVectorStore', noteId),
  performRAG: (query, k, noteId = null, options = {}) => ipcRenderer.invoke('performRAG', query, k, noteId, options),
  deleteSavedRagIndex: () => ipcRenderer.invoke('deleteSavedRagIndex'),
  getRagIndexStatus: () => ipcRenderer.invoke('getRagIndexStatus'),

  addNoteToVectorStore: (noteId, summary) => ipcRenderer.invoke('addNoteToVectorStore', noteId, summary),
  removeNoteFromVectorStore: (noteId) => ipcRenderer.invoke('removeNoteFromVectorStore', noteId),
  updateNoteToVectorStore: (noteId, newSummary) => ipcRenderer.invoke('updateNoteToVectorStore', noteId, newSummary),
  searchSimilarNotes: (query, k) => ipcRenderer.invoke('searchSimilarNotes', query, k),
  hasNoteInVectorStore: (noteId) => ipcRenderer.invoke('hasNoteInVectorStore', noteId),
  deleteSavedNoteIndex: () => ipcRenderer.invoke('deleteSavedNoteIndex'),

  addChatToVectorStore: (chatId, summary) => ipcRenderer.invoke('addChatToVectorStore', chatId, summary),
  removeChatFromVectorStore: (chatId) => ipcRenderer.invoke('removeChatFromVectorStore', chatId),
  updateChatToVectorStore: (chatId, newSummary) => ipcRenderer.invoke('updateChatToVectorStore', chatId, newSummary),
  searchSimilarChats: (query, k) => ipcRenderer.invoke('searchSimilarChats', query, k),
  hasChatInVectorStore: (chatId) => ipcRenderer.invoke('hasChatInVectorStore', chatId),
  deleteSavedChatIndex: () => ipcRenderer.invoke('deleteSavedChatIndex'),


  clipWebContent: (url) => ipcRenderer.invoke('clip-web-content', url),
  onVectorProcessingStatus: (callback) => ipcRenderer.on('vectorProcessingStatus', callback),
  onClipProgress: (callback) => ipcRenderer.on('clip-progress', callback),
  aiGeneration: {
    generate: (payload) => ipcRenderer.invoke('aiGeneration:generate', payload),
    stream: (payload) => ipcRenderer.invoke('aiGeneration:stream', payload),
    abort: (requestId) => ipcRenderer.invoke('aiGeneration:abort', requestId),
    onChunk: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:chunk', listener)
      return () => ipcRenderer.removeListener('aiGeneration:chunk', listener)
    },
    onDone: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:done', listener)
      return () => ipcRenderer.removeListener('aiGeneration:done', listener)
    },
    onError: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:error', listener)
      return () => ipcRenderer.removeListener('aiGeneration:error', listener)
    },
    onToolCall: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:tool-call', listener)
      return () => ipcRenderer.removeListener('aiGeneration:tool-call', listener)
    },
    onToolResult: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:tool-result', listener)
      return () => ipcRenderer.removeListener('aiGeneration:tool-result', listener)
    },
  },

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
