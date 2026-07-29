const { app, BrowserWindow, ipcMain, safeStorage, nativeTheme, nativeImage } = require('electron');
const path = require('path');
const fs = require('node:fs');
const { Worker } = require('node:worker_threads');
const {
  resolveInferenceWorkerPath,
  resolvePreloadPath,
  resolveRendererHtmlPath,
  resolveWindowIconPath,
  resolveDockIconPath,
} = require('./runtimePaths');
const {
  applyEvalUserDataOverride,
  resolveObbaseRealEvalConfig,
  scanObbaseCorpus,
} = require('./eval/obbase-real-eval-lib');

applyEvalUserDataOverride(app, process.env);

const ragVector = require('./RagVector');
const noteVectorStore = require('./noteVector');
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
const { createAiSecretStore } = require('./security/aiSecretStore');

import type { BrowserWindow as ElectronBrowserWindow } from 'electron'

export {}

type Settings = Record<string, unknown>

interface ModelManagerLike {
  on(event: 'progress', listener: (event: unknown) => void): void
  purgeStaleRepos(repositories: string[]): Promise<{ purged?: string[] }>
  status(): unknown
  ensureReady(): Promise<unknown>
  purge(kind: unknown): Promise<unknown>
}

interface InferenceClientLike {
  shutdown(): Promise<unknown>
}

interface McpControllerLike {
  initialize(): Promise<unknown>
  close(): Promise<unknown>
}

interface ProposalBridgeLike {
  close(): void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function requireModelManager(): ModelManagerLike {
  if (!modelManager) throw new Error('Inference model manager is not initialized')
  return modelManager
}

function requireInferenceClient(): InferenceClientLike {
  if (!inferenceClient) throw new Error('Inference client is not initialized')
  return inferenceClient
}

// 简易 settings 读写（替代 electron-store 10 的 ESM 限制）
function settingsPath(): string {
  return path.join(app.getPath('userData'), 'inference-settings.json');
}
function readSettings(): Settings {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
  catch (_) { return {}; }
}
function writeSettings(obj: Settings): void {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(obj, null, 2));
}

async function cleanupLegacyChatVectorIndex(): Promise<void> {
  const directory = path.join(app.getPath('userData'), 'LanceDB', 'chatVectorStore');
  await Promise.all([
    directory,
    `${directory}.bak`,
  ].map((target) => fs.promises.rm(target, { recursive: true, force: true })));
}

/**
 * 窗口头（渲染层 AppTitleBar）的高度，必须与 tokens.css 的 --titlebar-height
 * 一致：macOS 靠它算交通灯的垂直居中，Windows/Linux 靠它定 overlay 高度。
 */
const TITLE_BAR_HEIGHT = 44;
/** overlay 底色透明，让渲染层的画布色透出来，系统只画符号。 */
const TITLE_BAR_OVERLAY_COLOR = 'rgba(0, 0, 0, 0)';
const TITLE_BAR_SYMBOL_LIGHT = '#3d3d42';
const TITLE_BAR_SYMBOL_DARK = '#e8e8ea';

/**
 * 按平台产出窗口 chrome 配置。
 *
 * 两个分支不能合并：macOS 用 hiddenInset 保留原生交通灯，只把它挪到 44px 条的
 * 垂直中心；Windows/Linux 没有可保留的原生按钮，改用 titleBarOverlay 让系统把
 * 最小化/最大化/关闭画在透明覆盖层上，由渲染层为其右侧留出空位。
 */
function titleBarOptions(dark: boolean): Record<string, unknown> {
  if (process.platform === 'darwin') {
    return {
      titleBarStyle: 'hiddenInset',
      // y = (44 - 16) / 2：交通灯组连同 hover 环高约 16px。
      trafficLightPosition: { x: 16, y: 14 },
    };
  }
  return {
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: TITLE_BAR_OVERLAY_COLOR,
      symbolColor: dark ? TITLE_BAR_SYMBOL_DARK : TITLE_BAR_SYMBOL_LIGHT,
      height: TITLE_BAR_HEIGHT,
    },
  };
}

// 单例：在 app.whenReady 阶段创建，整个进程共享
let modelManager: ModelManagerLike | null = null;
let inferenceClient: InferenceClientLike | null = null;
let mainWindow: ElectronBrowserWindow | null = null;
let mcpController: McpControllerLike | null = null;
let proposalBridge: ProposalBridgeLike | null = null;
let proposalInboxReady = false;
let retrievalVerifiedThisSession = false;

function markRetrievalSuccess(): void {
  if (retrievalVerifiedThisSession) return;
  retrievalVerifiedThisSession = true;
  purgeStaleBackupsAfterVerifiedRetrieval([
    ragVector.vectorStoreDirectory,
    noteVectorStore.vectorStoreDirectory,
  ]).catch((error: unknown) => console.warn('purge .bak failed:', errorMessage(error)));
}

function createWindow (): void {
  const evalConfig = resolveObbaseRealEvalConfig(process.env);
  const window = new BrowserWindow({
    // 800×600 是 Electron 的默认值，从未调整过，但三栏布局（侧栏 200 + 编辑器 440
    // + 插件栏 300 + 间距）最少需要约 960px，导致面板被迫压缩、内容溢出。
    // 尺寸依据见 docs/next/frontend-layout-redesign.md §3.2/§3.3。
    width: 1440,
    height: 900,
    minWidth: 780,
    minHeight: 600,
    // 应用图标：dev 从 resources/ 取，打包后从 extraResources 取（macOS dock 图标
    // 由 .icns 提供，Windows/Linux 任务栏由该 icon 提供）。
    icon: resolveWindowIconPath(app, __dirname),
    // 首帧用系统外观近似：渲染层的主题偏好存在 localStorage，主进程读不到。
    // 渲染层挂载后会通过 window:setOverlayTheme 回写精确值。
    ...titleBarOptions(nativeTheme.shouldUseDarkColors),
    webPreferences: {
      preload: resolvePreloadPath(__dirname),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      webSecurity: true
    }
  });
  mainWindow = window

  window.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
  });

  const startUrl = evalConfig.enabled
    ? `${evalConfig.devServerUrl}#${evalConfig.routePath}`
    : (process.env.ELECTRON_RENDERER_URL || 'http://localhost:5173');

  if (evalConfig.enabled) {
    console.log(`[obbase-real-eval] loading ${startUrl}`);
    window.webContents.once('did-finish-load', async () => {
      const pageState = await window.webContents.executeJavaScript(`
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
    window.loadURL(startUrl);
  } else if (evalConfig.enabled) {
    window.loadFile(resolveRendererHtmlPath(__dirname), { hash: evalConfig.routePath });
  } else {
    window.loadFile(resolveRendererHtmlPath(__dirname));
  }

  // 添加向量处理状态通知
  const notifyVectorStatus = (status: unknown): void => {
    window.webContents.send('vectorProcessingStatus', status);
  };

  // 监听 worker 消息并转发
  ragVector.on('vectorStatus', (status: unknown) => {
    notifyVectorStatus(status);
  });

  /**
   * 全屏状态要推给渲染层：macOS 进全屏后交通灯移走，AppTitleBar 左侧那 78px
   * 让位区必须同步归零，否则整条内容会凭空右偏。
   *
   * did-finish-load 里补发一次当前值，是因为渲染层订阅发生在首帧之后 ——
   * 若窗口以全屏启动（系统恢复上次会话），那两个事件早就错过了。
   */
  const sendFullScreen = (value: boolean): void => {
    if (!window.isDestroyed()) window.webContents.send('window:fullscreen', value);
  };
  window.on('enter-full-screen', () => sendFullScreen(true));
  window.on('leave-full-screen', () => sendFullScreen(false));
  window.webContents.on('did-finish-load', () => sendFullScreen(window.isFullScreen()));

  installSessionSecurity(window.webContents.session);
  installWebContentsSecurity(window.webContents, { preventTopLevelNavigation: true });
  window.webContents.on('did-attach-webview', (_event, webContents) => {
    installSessionSecurity(webContents.session);
    installWebContentsSecurity(webContents);
  });
  window.webContents.on('did-start-loading', () => {
    proposalInboxReady = false;
  });
  window.once('closed', () => {
    proposalInboxReady = false;
    mainWindow = null;
  });
}


async function initializeVectorStores(embeddingConfig: unknown): Promise<void> {
  await ragVector.initialize(embeddingConfig);
  await noteVectorStore.initialize(embeddingConfig);
}

app.whenReady().then(() => {
  console.log('App ready');

  // macOS dev 下直接跑的是 Electron.app，Dock 默认显示 Electron 图标，BrowserWindow.icon
  // 对 Dock 无效。这里用 app.dock.setIcon() 覆盖；打包后 .app 自带 .icns，调用也无害。
  if (process.platform === 'darwin' && app.dock) {
    const dockIcon = resolveDockIconPath(app, __dirname);
    if (dockIcon) {
      app.dock.setIcon(nativeImage.createFromPath(dockIcon));
    }
  }

  cleanupLegacyChatVectorIndex().catch((error: unknown) => {
    console.warn('[migration] failed to remove legacy chat vector index:', errorMessage(error));
  });
  createWindow();

  proposalBridge = createProposalBridge({
    getWindow: () => (proposalInboxReady ? mainWindow : null),
  });
  const mcpConfigStore = createMcpConfigStore({
    filePath: path.join(app.getPath('userData'), 'mcp-settings.json'),
    safeStorage,
  });
  const controller = createMcpController({
    configStore: mcpConfigStore,
    retrievalService: createNoteRetrievalService({ ragVector }),
    proposalBridge,
    onStatusChange: (status: unknown) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('mcp:status', status);
      }
    },
  });
  mcpController = controller
  registerMcpIpc(ipcMain, {
    controller,
    proposalBridge,
    getWindow: () => mainWindow,
    markProposalInboxReady: () => { proposalInboxReady = true; },
  });
  controller.initialize().catch((error: unknown) => {
    console.error('[mcp] failed to initialize:', errorMessage(error));
  });

  // 初始化推理运行时（ModelManager + InferenceClient 单例）
  const userDataDir = app.getPath('userData');
  const manager = createModelManager({
    userDataDir,
    manifest: modelManifest,
    mirror: readSettings().mirror || 'hf-mirror.com',
    fetch: globalThis.fetch,
  });

  // 升级清理：把不在当前 manifest 内的旧 repo 目录删掉（一次性、无感）
  modelManager = manager
  manager
    .purgeStaleRepos([modelManifest.embed.repo, modelManifest.rerank.repo])
    .then((result: { purged?: string[] }) => {
      if (result.purged?.length) {
        console.log('[inference] purged stale repos:', result.purged.join(', '))
      }
    })
    .catch((error: unknown) => {
      console.warn('[inference] purgeStaleRepos failed (non-fatal):', errorMessage(error))
    })

  const client = createInferenceClient({
    modelManager: manager,
    spawnWorker: () => new Worker(resolveInferenceWorkerPath(__dirname)),
    manifest: modelManifest,
  });
  inferenceClient = client;
  setInferenceClientSingleton(client);

  // 转发 modelManager 的 progress 事件给渲染层
  manager.on('progress', (event: unknown) => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('inference:progress', event);
    }
  });

  const aiSecretStore = createAiSecretStore({
    filePath: path.join(userDataDir, 'ai-secrets.json'),
    safeStorage,
  });
  const resolveGenerationProfile = (profile: unknown) => {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      throw new Error('A valid AI profile is required')
    }
    const resolved = JSON.parse(JSON.stringify(profile)) as Record<string, any>
    const profileId = typeof resolved.id === 'string' ? resolved.id : ''
    if (!profileId) throw new Error('AI profile is missing an id')
    const interfaceType = resolved.interfaceType
    const endpointKey = interfaceType === 'anthropic' ? 'anthropic'
      : interfaceType === 'openaiCompatible' || interfaceType === 'openai' ? 'openaiCompatible'
        : null
    if (!endpointKey) return resolved
    const endpoint = resolved[endpointKey] && typeof resolved[endpointKey] === 'object'
      ? resolved[endpointKey]
      : {}
    const legacyApiKey = typeof endpoint.apiKey === 'string' ? endpoint.apiKey : ''
    let apiKey = aiSecretStore.get(profileId)
    if (!apiKey && legacyApiKey) {
      aiSecretStore.set(profileId, legacyApiKey)
      apiKey = legacyApiKey
    }
    if (!apiKey) throw new Error('No API key is saved for this AI profile')
    for (const name of ['openai', 'openaiCompatible', 'anthropic', 'azureOpenai']) {
      if (resolved[name] && typeof resolved[name] === 'object') resolved[name].apiKey = ''
    }
    resolved[endpointKey] = { ...endpoint, apiKey }
    return resolved
  };
  ipcMain.handle('aiSecrets:set', (_event: unknown, payload: unknown) => {
    const value = payload && typeof payload === 'object' ? payload as { profileId?: unknown; apiKey?: unknown } : {}
    if (typeof value.profileId !== 'string' || typeof value.apiKey !== 'string') throw new Error('Invalid API key payload')
    aiSecretStore.set(value.profileId, value.apiKey)
    return { profileId: value.profileId, hasApiKey: true }
  });
  ipcMain.handle('aiSecrets:delete', (_event: unknown, payload: unknown) => {
    const profileId = payload && typeof payload === 'object' ? (payload as { profileId?: unknown }).profileId : null
    if (typeof profileId !== 'string') throw new Error('Invalid profile id')
    aiSecretStore.delete(profileId)
    return { profileId, hasApiKey: false }
  });
  ipcMain.handle('aiSecrets:status', (_event: unknown, payload: unknown) => {
    const profileId = payload && typeof payload === 'object' ? (payload as { profileId?: unknown }).profileId : null
    if (typeof profileId !== 'string') throw new Error('Invalid profile id')
    return { profileId, hasApiKey: aiSecretStore.has(profileId) }
  });

  registerAiGenerationIpc(ipcMain, {
    getRagVector: () => ragVector,
    resolveGenerationProfile,
  });

  /**
   * 暗色下回写 Windows/Linux 的窗口控件符号色。
   *
   * 这些按钮由系统绘制，不受 CSS 变量影响，主题一变就必须显式改 symbolColor，
   * 否则暗色背景上会留下一组深色的最小化/关闭符号。macOS 的交通灯自适应外观，
   * 直接短路返回。
   */
  ipcMain.handle('window:setOverlayTheme', (_event: unknown, dark: boolean) => {
    if (process.platform === 'darwin') return false;
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    mainWindow.setTitleBarOverlay({
      color: TITLE_BAR_OVERLAY_COLOR,
      symbolColor: dark ? TITLE_BAR_SYMBOL_DARK : TITLE_BAR_SYMBOL_LIGHT,
      height: TITLE_BAR_HEIGHT,
    });
    return true;
  });
  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // 初始化RAG正文索引和笔记摘要索引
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

  // 剪切网页内容
  ipcMain.handle('clip-web-content', async (event, url) => {
    const progressCallback = (status: unknown): void => {
      event.sender.send('clip-progress', status);
    };
    return await clipWebContent(url, progressCallback);
  });

  // 推理运行时 IPC
  ipcMain.handle('inference:status', async () => requireModelManager().status());
  ipcMain.handle('inference:ensureReady', async () => {
    await requireModelManager().ensureReady();
    return true;
  });
  ipcMain.handle('inference:purge', async (_event, kind) => requireModelManager().purge(kind));
  ipcMain.handle('inference:setMirror', async (_event, mirror) => {
    const s = readSettings();
    s.mirror = mirror;
    writeSettings(s);
    return true;
  });

  // 索引重建 IPC
  ipcMain.handle('rag:needsRebuild', async () => checkAnyStoreNeedsRebuild([
    ragVector.vectorStoreDirectory,
    noteVectorStore.vectorStoreDirectory,
  ]));
  ipcMain.handle('rag:rebuild', async () => {
    const stores = [
      buildRebuildStoreAdapter('rag', ragVector),
      buildRebuildStoreAdapter('note', noteVectorStore),
    ].filter(Boolean);
    await runIndexRebuild({
      stores,
      embedClient: requireInferenceClient(),
      onProgress: (event: unknown) => {
        for (const w of BrowserWindow.getAllWindows()) w.webContents.send('rag:rebuildProgress', event);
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
