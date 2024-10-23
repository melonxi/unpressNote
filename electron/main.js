const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const ragVector = require('./RagVector');
const noteVectorStore = require('./noteVector');
const chatVectorStore = require('./chatVector');
const { clipWebContent } = require('./clipper');

let vectorStore;
let globalEmbeddingConfig;
let globalEmbeddings;
let vectorStoreDirectory; // 新增全局变量

// 在app.whenReady()之前初始化vectorStoreDirectory
vectorStoreDirectory = path.join(app.getPath('userData'), 'vectorstore');

function createWindow () {
  const mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}


async function initializeVectorStores(embeddingConfig) {
  await ragVector.initialize(embeddingConfig);
  await noteVectorStore.initialize(embeddingConfig);
  await chatVectorStore.initialize(embeddingConfig);
}

app.whenReady().then(() => {
  console.log('App ready');
  createWindow();
  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // 设置 IPC 处理程序
  ipcMain.handle('initializeVectorStores', async (event, embeddingConfig) => {
    try {
      await initializeVectorStores(embeddingConfig);
      return true;
    } catch (error) {
      console.error('Error initializing vector stores:', error);
      throw error;
    }
  });

  ipcMain.handle('addDocumentToVectorStore', async (event, docs) => {
    try {
      await ragVector.addDocuments(docs);
      return true;
    } catch (error) {
      console.error('Error adding documents to vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('performRAG', async (event, query, k) => {
    try {
      return await ragVector.performRAG(query, k);
    } catch (error) {
      console.error('Error performing RAG search:', error);
      throw error;
    }
  });

  ipcMain.handle('saveVectorStore', async () => {
    try {
      await ragVector.save();
      return ragVector.vectorStoreDirectory;
    } catch (error) {
      console.error('Error saving vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('loadVectorStore', async (event, embeddingConfig) => {
    try {
      await ragVector.load(embeddingConfig);
      return ragVector.vectorStoreDirectory;
    } catch (error) {
      console.error('Error loading vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('deleteSavedIndex', async () => {
    try {
      await ragVector.deleteSavedIndex();
      return ragVector.vectorStoreDirectory;
    } catch (error) {
      console.error('Error deleting saved index:', error);
      throw error;
    }
  });

  ipcMain.handle('removeDocumentsFromVectorStore', async (event, noteId) => {
    try {
      await ragVector.removeDocuments(noteId);
      return true;
    } catch (error) {
      console.error('Error removing documents from vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('addNoteToVectorStore', async (event, noteId, summary) => {
    try {
      await noteVectorStore.addNote(noteId, summary);
      await noteVectorStore.save();
      return true;
    } catch (error) {
      console.error('Error adding note to vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('addChatToVectorStore', async (event, chatId, summary) => {
    try {
      await chatVectorStore.addChat(chatId, summary);
      await chatVectorStore.save();
      return true;
    } catch (error) {
      console.error('Error adding chat to vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('searchSimilarNotes', async (event, query, k) => {
    try {
      return await noteVectorStore.searchSimilarNotes(query, k);
    } catch (error) {
      console.error('Error searching similar notes:', error);
      throw error;
    }
  });

  ipcMain.handle('searchSimilarChats', async (event, query, k) => {
    try {
      return await chatVectorStore.searchSimilarChats(query, k);
    } catch (error) {
      console.error('Error searching similar chats:', error);
      throw error;
    }
  });

  ipcMain.handle('removeNoteFromVectorStore', async (event, noteId) => {
    try {
      await noteVectorStore.removeNote(noteId);
      return true;
    } catch (error) {
      console.error('Error removing note from vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('clip-web-content', async (event, url) => {
    return await clipWebContent(url);
  });
});

// 修改应用退出前的处理
app.on('will-quit', (event) => {
  // 不再需要阻止应用立即退出，因为不需要手动保存
  console.log('应用程序正在退出');
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
