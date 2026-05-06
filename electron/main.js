const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const ragVector = require('./RagVector');
const noteVectorStore = require('./noteVector');
const chatVectorStore = require('./chatVector');
const { clipWebContent } = require('./clipper');
const { registerAiGenerationIpc } = require('./aiGeneration');
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const cors = require('cors');

function createWindow () {
  const mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      webSecurity: true
    }
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // 添加向量处理状态通知
  const notifyVectorStatus = (status) => {
    mainWindow.webContents.send('vectorProcessingStatus', status);
  };

  // 监听 worker 消息并转发
  ragVector.on('vectorStatus', (status) => {
    notifyVectorStatus(status);
  });

  // 添加 session 配置
  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(true)
  })

  // 添加安全策略配置
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders((details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders } })
  })

  // 处理证书错误
  app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
    event.preventDefault()
    callback(true)
  })
}


async function initializeVectorStores(embeddingConfig) {
  await ragVector.initialize(embeddingConfig);
  await noteVectorStore.initialize(embeddingConfig);
  await chatVectorStore.initialize(embeddingConfig);
}

// 添加代理服务器相关代码
function createProxyServer() {
  const app = express();
  
  // 启用 CORS
  app.use(cors());
  
  // 配置代理
  app.use('/', createProxyMiddleware({
    target: 'https://api.openai.com',
    changeOrigin: true,
    router: (req) => req.headers['x-target-url'],
    pathRewrite: {'^/': ''},
    onProxyReq: (proxyReq, req, res) => {
      // 删除可能导致问题的头部
      delete proxyReq.headers['x-target-url'];
    },
    onError: (err, req, res) => {
      console.error('Proxy error:', err);
      res.status(500).send('Proxy error: ' + err.message);
    }
  }));

  // 使用随机端口启动服务器
  return app.listen(0);
}

app.whenReady().then(() => {
  console.log('App ready');
  createWindow();
  registerAiGenerationIpc(ipcMain);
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

    // 从RAG向量存储中移除文档
  ipcMain.handle('removeDocumentsFromVectorStore', async (event, noteId) => {
    try {
      await ragVector.removeDocuments(noteId);
      return true;
    } catch (error) {
      console.error('Error removing documents from vector store:', error);
      throw error;
    }
  });

  // 执行RAG搜索
  ipcMain.handle('performRAG', async (event, query, k, noteId = null) => {
    try {
      return await ragVector.performRAG(query, k, noteId);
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

  // 创建代理服务器并暴露端口信息给渲染进程
  const proxyServer = createProxyServer();
  const proxyPort = proxyServer.address().port;
  
  // 添加一个新的IPC处理器来获取代理端口
  ipcMain.handle('get-proxy-port', () => proxyPort);
});

// 修改应用退出前的处理
app.on('will-quit', (event) => {
  // 不再需要阻止应用立即退出，因为不需要手动保存
  console.log('应用程序正在退出');
});

// 关闭所有窗口时退出应用
app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

// 添加这些安全策略配置
app.commandLine.appendSwitch('ignore-certificate-errors')
app.commandLine.appendSwitch('disable-site-isolation-trials')

// 如果还有问题，可以尝试添加这个配置
app.on('web-contents-created', (event, contents) => {
  contents.on('will-navigate', (event, navigationUrl) => {
    // 允许导航
  })
  
  contents.setWindowOpenHandler(({ url }) => {
    return { action: 'allow' }
  })
})
