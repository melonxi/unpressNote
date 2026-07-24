const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('node:fs');
const { Worker } = require('node:worker_threads');
const {
  resolveInferenceWorkerPath,
  resolvePreloadPath,
  resolveRendererHtmlPath,
} = require('./runtimePaths');
const {
  applyEvalUserDataOverride,
  resolveObbaseRealEvalConfig,
  scanObbaseCorpus,
} = require('./eval/obbase-real-eval-lib');

applyEvalUserDataOverride(app, process.env);

const ragVector = require('./RagVector');
const noteVectorStore = require('./noteVector');
const chatVectorStore = require('./chatVector');
const { clipWebContent } = require('./clipper');
const { registerAiGenerationIpc } = require('./aiGeneration');
const modelManifest = require('./inference/modelManifest');
const { createModelManager } = require('./inference/modelManager');
const { createInferenceClient, setInferenceClientSingleton } = require('./inference/inferenceClient');
const { runIndexRebuild } = require('./migration/indexRebuild');
const {
  buildRebuildStoreAdapter,
  checkAnyStoreNeedsRebuild,
  purgeStaleBackupsAfterVerifiedRetrieval,
} = require('./migration/storeAdapters');
const {
  installSessionSecurity,
  installWebContentsSecurity,
} = require('./security/sessionSecurity');
const { createMcpConfigStore } = require('./mcp/configStore');
const { createMcpController } = require('./mcp/controller');
const { registerMcpIpc } = require('./mcp/ipc');
const { createProposalBridge } = require('./mcp/proposalBridge');
const { createNoteRetrievalService } = require('./knowledge/noteRetrievalService');

// 简易 settings 读写（替代 electron-store 10 的 ESM 限制）
function settingsPath() {
  return path.join(app.getPath('userData'), 'inference-settings.json');
}
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
  catch (_) { return {}; }
}
function writeSettings(obj) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(obj, null, 2));
}

// 单例：在 app.whenReady 阶段创建，整个进程共享
let modelManager = null;
let inferenceClient = null;
let mainWindow = null;
let mcpController = null;
let proposalBridge = null;
let proposalInboxReady = false;
let retrievalVerifiedThisSession = false;

function markRetrievalSuccess() {
  if (retrievalVerifiedThisSession) return;
  retrievalVerifiedThisSession = true;
  purgeStaleBackupsAfterVerifiedRetrieval([
    ragVector.vectorStoreDirectory,
    chatVectorStore.vectorStoreDirectory,
    noteVectorStore.vectorStoreDirectory,
  ]).catch((e) => console.warn('purge .bak failed:', e.message));
}

function createWindow () {
  const evalConfig = resolveObbaseRealEvalConfig(process.env);
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: resolvePreloadPath(__dirname),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      webSecurity: true
    }
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
  });

  const startUrl = evalConfig.enabled
    ? `${evalConfig.devServerUrl}#${evalConfig.routePath}`
    : (process.env.ELECTRON_RENDERER_URL || 'http://localhost:5173');

  if (evalConfig.enabled) {
    console.log(`[obbase-real-eval] loading ${startUrl}`);
    mainWindow.webContents.once('did-finish-load', async () => {
      const pageState = await mainWindow.webContents.executeJavaScript(`
        JSON.stringify({
          href: window.location.href,
          hash: window.location.hash,
          bodyText: document.body.innerText.slice(0, 300),
        })
      `);
      console.log(`[obbase-real-eval] page ${pageState}`);
    });
  }

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL(startUrl);
  } else if (evalConfig.enabled) {
    mainWindow.loadFile(resolveRendererHtmlPath(__dirname), { hash: evalConfig.routePath });
  } else {
    mainWindow.loadFile(resolveRendererHtmlPath(__dirname));
  }

  // 添加向量处理状态通知
  const notifyVectorStatus = (status) => {
    mainWindow.webContents.send('vectorProcessingStatus', status);
  };

  // 监听 worker 消息并转发
  ragVector.on('vectorStatus', (status) => {
    notifyVectorStatus(status);
  });

  installSessionSecurity(mainWindow.webContents.session);
  installWebContentsSecurity(mainWindow.webContents, { preventTopLevelNavigation: true });
  mainWindow.webContents.on('did-attach-webview', (_event, webContents) => {
    installSessionSecurity(webContents.session);
    installWebContentsSecurity(webContents);
  });
  mainWindow.webContents.on('did-start-loading', () => {
    proposalInboxReady = false;
  });
  mainWindow.once('closed', () => {
    proposalInboxReady = false;
    mainWindow = null;
  });
}


async function initializeVectorStores(embeddingConfig) {
  await ragVector.initialize(embeddingConfig);
  await noteVectorStore.initialize(embeddingConfig);
  await chatVectorStore.initialize(embeddingConfig);
}

app.whenReady().then(() => {
  console.log('App ready');
  createWindow();

  proposalBridge = createProposalBridge({
    getWindow: () => (proposalInboxReady ? mainWindow : null),
  });
  const mcpConfigStore = createMcpConfigStore({
    filePath: path.join(app.getPath('userData'), 'mcp-settings.json'),
    safeStorage,
  });
  mcpController = createMcpController({
    configStore: mcpConfigStore,
    retrievalService: createNoteRetrievalService({ ragVector }),
    proposalBridge,
    onStatusChange: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('mcp:status', status);
      }
    },
  });
  registerMcpIpc(ipcMain, {
    controller: mcpController,
    proposalBridge,
    getWindow: () => mainWindow,
    markProposalInboxReady: () => { proposalInboxReady = true; },
  });
  mcpController.initialize().catch((error) => {
    console.error('[mcp] failed to initialize:', error.message);
  });

  // 初始化推理运行时（ModelManager + InferenceClient 单例）
  const userDataDir = app.getPath('userData');
  modelManager = createModelManager({
    userDataDir,
    manifest: modelManifest,
    mirror: readSettings().mirror || 'hf-mirror.com',
    fetch: globalThis.fetch,
  });

  // 升级清理：把不在当前 manifest 内的旧 repo 目录删掉（一次性、无感）
  modelManager
    .purgeStaleRepos([modelManifest.embed.repo, modelManifest.rerank.repo])
    .then((result) => {
      if (result.purged?.length) {
        console.log('[inference] purged stale repos:', result.purged.join(', '))
      }
    })
    .catch((err) => {
      console.warn('[inference] purgeStaleRepos failed (non-fatal):', err.message)
    })

  inferenceClient = createInferenceClient({
    modelManager,
    spawnWorker: () => new Worker(resolveInferenceWorkerPath(__dirname)),
    manifest: modelManifest,
  });
  setInferenceClientSingleton(inferenceClient);

  // 转发 modelManager 的 progress 事件给渲染层
  modelManager.on('progress', (e) => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('inference:progress', e);
    }
  });

  registerAiGenerationIpc(ipcMain, {
    getRagVector: () => ragVector,
  });
  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // 初始化向量存储，包括RAG、笔记摘要记录、聊天记录摘要记录
  ipcMain.handle('initializeVectorStores', async (event, embeddingConfig) => {
    try {
      await initializeVectorStores(embeddingConfig);
      return true;
    } catch (error) {
      console.error('Error initializing vector stores:', error);
      throw error;
    }
  });

  // 添加文档到RAG向量存储
  ipcMain.handle('addDocumentToVectorStore', async (event, docs) => {
    try {
      const result = await ragVector.addDocuments(docs);
      return result;
    } catch (error) {
      console.error('Error adding documents to vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('addDocumentToVectorStoreCached', async (event, docs) => {
    try {
      const result = await ragVector.addDocumentsCached(docs);
      return result;
    } catch (error) {
      console.error('Error adding cached documents to vector store:', error);
      throw error;
    }
  });

    // 从RAG向量存储中移除文档
  ipcMain.handle('removeDocumentsFromVectorStore', async (event, noteId) => {
    try {
      // Boundary validation; RagVector.removeDocuments also asserts.
      const { assertSafeNoteId } = require('./rag/noteIdSql');
      assertSafeNoteId(noteId);
      await ragVector.removeDocuments(noteId);
      return true;
    } catch (error) {
      console.error('Error removing documents from vector store:', error);
      throw error;
    }
  });

  // 执行RAG搜索
  ipcMain.handle('performRAG', async (event, query, k, noteId = null, options = {}) => {
    try {
      const result = await ragVector.performRAG(query, k, noteId, options);
      markRetrievalSuccess();
      return result;
    } catch (error) {
      console.error('Error performing RAG search:', error);
      throw error;
    }
  });

  // 完整删除RAG向量存储库
  ipcMain.handle('deleteSavedRagIndex', async () => {
    try {
      await ragVector.deleteSavedRagIndex();
      return ragVector.vectorStoreDirectory;
    } catch (error) {
      console.error('Error deleting saved index:', error);
      throw error;
    }
  });

  ipcMain.handle('getRagIndexStatus', async () => {
    try {
      return await ragVector.getIndexStatus();
    } catch (error) {
      console.error('Error reading RAG index status:', error);
      throw error;
    }
  });



  // 添加笔记到笔记摘要记录向量存储
  ipcMain.handle('addNoteToVectorStore', async (event, noteId, summary) => {
    try {
      await noteVectorStore.addNote(noteId, summary);
      return true;
    } catch (error) {
      console.error('Error adding note to vector store:', error);
      throw error;
    }
  });

  // 从笔记摘要记录向量存储中移除笔记
  ipcMain.handle('removeNoteFromVectorStore', async (event, noteId) => {
    try {
      await noteVectorStore.removeNote(noteId);
      return true;
    } catch (error) {
      console.error('Error removing note from vector store:', error);
      throw error;
    }
  });

  // 更新笔记摘要记录
  ipcMain.handle('updateNoteToVectorStore', async (event, noteId, newSummary) => {
    try {
      await noteVectorStore.updateNote(noteId, newSummary);
      return true;
    } catch (error) {
      console.error('Error updating note:', error);
      throw error;
    }
  });

  // 搜索相似笔记
  ipcMain.handle('searchSimilarNotes', async (event, query, k) => {
    try {
      return await noteVectorStore.searchSimilarNotes(query, k);
    } catch (error) {
      console.error('Error searching similar notes:', error);
      throw error;
    }
  });

  // 检查笔记是否存在于向量存储中
  ipcMain.handle('hasNoteInVectorStore', async (event, noteId) => {
    try {
      return await noteVectorStore.hasNote(noteId);
    } catch (error) {
      console.error('Error checking note existence:', error);
      throw error;
    }
  });

  // 完整删除笔记摘要记录向量存储库
  ipcMain.handle('deleteSavedNoteIndex', async () => {
    try {
      await noteVectorStore.deleteSavedNoteIndex();
      return noteVectorStore.vectorStoreDirectory;
    } catch (error) {
      console.error('Error deleting saved index:', error);
      throw error;
    }
  });

  // 添加聊天记录到聊天记录摘要记录向量存储
  ipcMain.handle('addChatToVectorStore', async (event, chatId, summary) => {
    try {
      await chatVectorStore.addChat(chatId, summary);
      return true;
    } catch (error) {
      console.error('Error adding chat to vector store:', error);
      throw error;
    }
  });

  // 从聊天记录摘要记录向量存储中移除聊天记录
  ipcMain.handle('removeChatFromVectorStore', async (event, chatId) => {
    try {
      await chatVectorStore.removeChat(chatId);
      return true;
    } catch (error) {
      console.error('Error removing chat from vector store:', error);
      throw error;
    }
  });

  // 更新聊天记录摘要记录
  ipcMain.handle('updateChatToVectorStore', async (event, chatId, newSummary) => {
    try {
      await chatVectorStore.updateChat(chatId, newSummary);
      return true;
    } catch (error) {
      console.error('Error updating chat:', error);
      throw error;
    }
  });

  // 搜索相似聊天记录
  ipcMain.handle('searchSimilarChats', async (event, query, k) => {
    try {
      return await chatVectorStore.searchSimilarChats(query, k);
    } catch (error) {
      console.error('Error searching similar chats:', error);
      throw error;
    }
  });

  // 检查聊天记录是否存在于向量存储中
  ipcMain.handle('hasChatInVectorStore', async (event, chatId) => {
    try {
      return await chatVectorStore.hasChat(chatId);
    } catch (error) {
      console.error('Error checking chat existence:', error);
      throw error;
    }
  });

  // 完整删除聊天记录摘要记录向量存储库
  ipcMain.handle('deleteSavedChatIndex', async () => {
    try {
      await chatVectorStore.deleteSavedChatIndex();
      return chatVectorStore.vectorStoreDirectory;
    } catch (error) {
      console.error('Error deleting saved index:', error);
      throw error;
    }
  });

  // 剪切网页内容
  ipcMain.handle('clip-web-content', async (event, url) => {
    const progressCallback = (status) => {
      event.sender.send('clip-progress', status);
    };
    return await clipWebContent(url, progressCallback);
  });

  // 推理运行时 IPC
  ipcMain.handle('inference:status', async () => modelManager.status());
  ipcMain.handle('inference:ensureReady', async () => {
    await modelManager.ensureReady();
    return true;
  });
  ipcMain.handle('inference:purge', async (_event, kind) => modelManager.purge(kind));
  ipcMain.handle('inference:setMirror', async (_event, mirror) => {
    const s = readSettings();
    s.mirror = mirror;
    writeSettings(s);
    return true;
  });

  // 索引重建 IPC
  ipcMain.handle('rag:needsRebuild', async () => checkAnyStoreNeedsRebuild([
    ragVector.vectorStoreDirectory,
    chatVectorStore.vectorStoreDirectory,
    noteVectorStore.vectorStoreDirectory,
  ]));
  ipcMain.handle('rag:rebuild', async () => {
    const stores = [
      buildRebuildStoreAdapter('rag', ragVector),
      buildRebuildStoreAdapter('chat', chatVectorStore),
      buildRebuildStoreAdapter('note', noteVectorStore),
    ].filter(Boolean);
    await runIndexRebuild({
      stores,
      embedClient: inferenceClient,
      onProgress: (e) => {
        for (const w of BrowserWindow.getAllWindows()) w.webContents.send('rag:rebuildProgress', e);
      },
    });
    return true;
  });
  ipcMain.handle('eval:getConfig', async () => {
    const config = resolveObbaseRealEvalConfig(process.env);
    if (!config.enabled) throw new Error('obbase-real eval mode is not enabled');
    return config;
  });

  ipcMain.handle('eval:scanObbaseCorpus', async () => {
    const config = resolveObbaseRealEvalConfig(process.env);
    if (!config.enabled) throw new Error('obbase-real eval mode is not enabled');
    return scanObbaseCorpus(config.obbaseDir, { maxCharsPerNote: config.maxCharsPerNote });
  });

  ipcMain.handle('eval:readTextFile', async (_event, targetPath) => {
    return fs.readFileSync(path.resolve(targetPath), 'utf8');
  });

  ipcMain.handle('eval:writeTextFile', async (_event, targetPath, content) => {
    const abs = path.resolve(targetPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, String(content));
    return abs;
  });

  ipcMain.handle('eval:finish', async (_event, payload) => {
    console.log('[obbase-real-eval]', payload);
    setTimeout(() => app.quit(), 50);
    return true;
  });

});

let shutdownStarted = false;
let shutdownComplete = false;
app.on('before-quit', (event) => {
  if (shutdownComplete) return;
  event.preventDefault();
  if (shutdownStarted) return;
  shutdownStarted = true;
  proposalBridge?.close();
  Promise.allSettled([
    inferenceClient?.shutdown(),
    mcpController?.close(),
  ]).then((results) => {
    for (const result of results) {
      if (result.status === 'rejected') console.error('shutdown error:', result.reason?.message || result.reason);
    }
    shutdownComplete = true;
    app.quit();
  });
});

// 关闭所有窗口时退出应用
app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
