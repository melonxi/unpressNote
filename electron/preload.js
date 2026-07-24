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

  // 推理运行时
  inference: {
    status: () => ipcRenderer.invoke('inference:status'),
    ensureReady: () => ipcRenderer.invoke('inference:ensureReady'),
    purge: (kind) => ipcRenderer.invoke('inference:purge', kind),
    setMirror: (mirror) => ipcRenderer.invoke('inference:setMirror', mirror),
    onProgress: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('inference:progress', listener)
      return () => ipcRenderer.removeListener('inference:progress', listener)
    },
  },

  // 索引重建
  rag: {
    needsRebuild: () => ipcRenderer.invoke('rag:needsRebuild'),
    rebuild: () => ipcRenderer.invoke('rag:rebuild'),
    onRebuildProgress: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('rag:rebuildProgress', listener)
      return () => ipcRenderer.removeListener('rag:rebuildProgress', listener)
    },
  },
  eval: {
    getConfig: () => ipcRenderer.invoke('eval:getConfig'),
    scanObbaseCorpus: () => ipcRenderer.invoke('eval:scanObbaseCorpus'),
    readTextFile: (targetPath) => ipcRenderer.invoke('eval:readTextFile', targetPath),
    writeTextFile: (targetPath, content) => ipcRenderer.invoke('eval:writeTextFile', targetPath, content),
    finish: (payload) => ipcRenderer.invoke('eval:finish', payload),
  },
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
  knowledgeRetrieval: {
    grounded: (payload) => ipcRenderer.invoke('knowledgeRetrieval:grounded', payload),
    abort: (requestId) => ipcRenderer.invoke('aiGeneration:abort', requestId),
    onProgress: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('knowledgeRetrieval:progress', listener)
      return () => ipcRenderer.removeListener('knowledgeRetrieval:progress', listener)
    },
  },
  mcp: {
    getStatus: () => ipcRenderer.invoke('mcp:getStatus'),
    enable: (options = {}) => ipcRenderer.invoke('mcp:enable', options),
    disable: () => ipcRenderer.invoke('mcp:disable'),
    rotateToken: () => ipcRenderer.invoke('mcp:rotateToken'),
    getClaudeCodeConfig: () => ipcRenderer.invoke('mcp:getClaudeCodeConfig'),
    markProposalInboxReady: () => ipcRenderer.invoke('mcp:proposalInboxReady'),
    ackProposal: (proposalId, ok) => ipcRenderer.invoke('mcp:ackProposal', { proposalId, ok }),
    onStatus: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('mcp:status', listener)
      return () => ipcRenderer.removeListener('mcp:status', listener)
    },
    onProposal: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('mcp:proposal', listener)
      return () => ipcRenderer.removeListener('mcp:proposal', listener)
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
