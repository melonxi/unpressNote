const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { HNSWLib } = require("@langchain/community/vectorstores/hnswlib");
const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");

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

async function initializeVectorStore(embeddingConfig) {
  console.log('当前在主进程的初始化呈现中，从渲染进程获取到:', JSON.stringify(embeddingConfig));
  globalEmbeddingConfig = embeddingConfig;
  
  if (embeddingConfig.interfaceType === 'openai') {
    globalEmbeddings = new OpenAIEmbeddings({
      openAIApiKey: embeddingConfig.apiKey,
      modelName: embeddingConfig.model,
    });
  } else if (embeddingConfig.interfaceType === 'ollama') {
    globalEmbeddings = new OllamaEmbeddings({
      baseUrl: embeddingConfig.baseUrl,
      model: embeddingConfig.model,
      requestOptions: {
        useMmap: embeddingConfig.useMmap,
        numThread: embeddingConfig.numThread,
        numGpu: embeddingConfig.numGpu,
      },
    });
  } else {
    throw new Error('Unsupported embedding interface type');
  }
  
  try {
    vectorStore = await HNSWLib.load(vectorStoreDirectory, globalEmbeddings);
    console.log('现有向量存储加载成功');
  } catch (error) {
    console.log('未找到现有向量存储或加载出错，初始化新的向量存储');
    // Create an empty vector store without calling fromDocuments
    vectorStore = new HNSWLib(globalEmbeddings, {
      space: 'cosine',
      numDimensions: globalEmbeddings.dimensions
    });
    console.log('hnswLib初始化成功，创建了一个空的向量库实例');
    // Don't auto-save here, as the store is empty
  }
}

app.whenReady().then(() => {
  console.log('App ready');
  createWindow();
  app.on('activate', function () {
    console.log('App activate');
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // 设置 IPC 处理程序
  ipcMain.handle('initializeVectorStore', async (event, embeddingConfig) => {
    console.log('Received request to initialize vector store');
    try {
      // 确保只传递必要的、可序列化的配置
      const serializableConfig = {
        interfaceType: embeddingConfig.interfaceType,
        apiKey: embeddingConfig.apiKey,
        model: embeddingConfig.model,
        baseUrl: embeddingConfig.baseUrl,
        useMmap: embeddingConfig.useMmap,
        numThread: embeddingConfig.numThread,
        numGpu: embeddingConfig.numGpu,
      };
      await initializeVectorStore(serializableConfig);
      console.log('Vector store initialization completed');
      return true;
    } catch (error) {
      console.error('Error initializing vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('addDocumentToVectorStore', async (event, docs) => {
    console.log(`Adding ${docs.length} documents to vector store`);
    try {
      await vectorStore.addDocuments(docs);
      console.log('Documents added successfully');
      await autoSaveVectorStore(); // 自动保存
      return true;
    } catch (error) {
      console.error('Error adding documents to vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('performRAG', async (event, query, k) => {
    console.log(`Performing RAG search with query: "${query}", k: ${k}`);
    try {
      const results = await vectorStore.similaritySearchWithScore(query, k);
      console.log(`RAG search completed, found ${results.length} results`);
      return results;
    } catch (error) {
      console.error('Error performing RAG search:', error);
      throw error;
    }
  });

  ipcMain.handle('saveVectorStore', async () => {
    await vectorStore.save(vectorStoreDirectory);
    return vectorStoreDirectory;
  });

  ipcMain.handle('loadVectorStore', async (event, embeddingConfig) => {
    if (!globalEmbeddings) {
      await initializeVectorStore(embeddingConfig);
    }
    try {
      vectorStore = await HNSWLib.load(vectorStoreDirectory, globalEmbeddings);
      console.log('Vector store loaded successfully');
      return vectorStoreDirectory;
    } catch (error) {
      console.error('Error loading vector store:', error);
      throw error;
    }
  });

  ipcMain.handle('deleteSavedIndex', async () => {
    await HNSWLib.delete({ directory: vectorStoreDirectory });
    return vectorStoreDirectory;
  });

  ipcMain.handle('removeDocumentsFromVectorStore', async (event, noteId) => {
    console.log(`Removing documents for noteId: ${noteId} from vector store`);
    try {
      const documentsToKeep = await vectorStore.similaritySearch("", vectorStore.index.getCurrentCount());
      const filteredDocuments = documentsToKeep.filter(doc => doc.metadata.noteId !== noteId);
      
      // 使用全局 embeddings 变量重新初始化向量存储
      vectorStore = await HNSWLib.fromDocuments(filteredDocuments, globalEmbeddings);
      
      console.log(`Documents for noteId ${noteId} removed successfully`);
      await autoSaveVectorStore();
      return true;
    } catch (error) {
      console.error('Error removing documents from vector store:', error);
      throw error;
    }
  });
});

// 自动保存函数
async function autoSaveVectorStore() {
  if (vectorStore) {
    await vectorStore.save(vectorStoreDirectory);
    console.log('Vector store auto-saved',"保存路径：",vectorStoreDirectory);
  }
}

// 在应用退出前保存
app.on('will-quit', async (event) => {
  event.preventDefault(); // 防止应用立即退出
  await autoSaveVectorStore();
  app.exit(0);
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
