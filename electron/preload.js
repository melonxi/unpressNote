const { contextBridge, ipcRenderer } = require('electron');

/**
 * @template TPayload
 * @param {string} channel
 * @param {import('../src/types/ipc').PayloadListener<TPayload>} callback
 * @returns {import('../src/types/ipc').Unsubscribe}
 */
function subscribe(channel, callback) {
  /**
   * @param {import('electron').IpcRendererEvent} _event
   * @param {TPayload} payload
   */
  const listener = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/**
 * The renderer currently exposes one lifecycle-bound subscriber for vector
 * processing status. Keep the Electron listener here so a later subscription
 * (or an explicit `null` during unmount) can safely replace it.
 *
 * @type {import('../src/types/ipc').LegacyIpcListener<import('../src/types/ipc').VectorProcessingStatus> | null}
 */
let vectorProcessingStatusListener = null

/** @type {import('../src/types/ipc').ElectronAPI} */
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
  onVectorProcessingStatus: (callback) => {
    if (vectorProcessingStatusListener) {
      ipcRenderer.removeListener('vectorProcessingStatus', vectorProcessingStatusListener)
      vectorProcessingStatusListener = null
    }

    if (callback) {
      vectorProcessingStatusListener = callback
      ipcRenderer.on('vectorProcessingStatus', vectorProcessingStatusListener)
    }
  },
  onClipProgress: (callback) => {
    if (typeof callback === 'function') {
      ipcRenderer.on('clip-progress', callback)
    }
  },

  // 推理运行时
  inference: {
    status: () => ipcRenderer.invoke('inference:status'),
    ensureReady: () => ipcRenderer.invoke('inference:ensureReady'),
    purge: (kind) => ipcRenderer.invoke('inference:purge', kind),
    setMirror: (mirror) => ipcRenderer.invoke('inference:setMirror', mirror),
    onProgress: (callback) => subscribe('inference:progress', callback),
  },

  // 索引重建
  rag: {
    needsRebuild: () => ipcRenderer.invoke('rag:needsRebuild'),
    rebuild: () => ipcRenderer.invoke('rag:rebuild'),
    onRebuildProgress: (callback) => subscribe('rag:rebuildProgress', callback),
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
    onChunk: (callback) => subscribe('aiGeneration:chunk', callback),
    onDone: (callback) => subscribe('aiGeneration:done', callback),
    onError: (callback) => subscribe('aiGeneration:error', callback),
    onToolCall: (callback) => subscribe('aiGeneration:tool-call', callback),
    onToolResult: (callback) => subscribe('aiGeneration:tool-result', callback),
  },
  knowledgeRetrieval: {
    grounded: (payload) => ipcRenderer.invoke('knowledgeRetrieval:grounded', payload),
    abort: (requestId) => ipcRenderer.invoke('aiGeneration:abort', requestId),
    onProgress: (callback) => subscribe('knowledgeRetrieval:progress', callback),
  },
  mcp: {
    getStatus: () => ipcRenderer.invoke('mcp:getStatus'),
    enable: (options = {}) => ipcRenderer.invoke('mcp:enable', options),
    disable: () => ipcRenderer.invoke('mcp:disable'),
    rotateToken: () => ipcRenderer.invoke('mcp:rotateToken'),
    getClaudeCodeConfig: () => ipcRenderer.invoke('mcp:getClaudeCodeConfig'),
    markProposalInboxReady: () => ipcRenderer.invoke('mcp:proposalInboxReady'),
    ackProposal: (proposalId, ok) => ipcRenderer.invoke('mcp:ackProposal', { proposalId, ok }),
    onStatus: (callback) => subscribe('mcp:status', callback),
    onProposal: (callback) => subscribe('mcp:proposal', callback),
  },

};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

window.addEventListener('DOMContentLoaded', () => {
  /**
   * @param {string} selector
   * @param {string} text
   */
  const replaceText = (selector, text) => {
    const element = document.getElementById(selector)
    if (element) element.innerText = text
  }

  for (const dependency of ['chrome', 'node', 'electron']) {
    replaceText(`${dependency}-version`, process.versions[dependency] ?? '')
  }
});
