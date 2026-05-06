const { parentPort } = require('worker_threads');
const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const { HuggingFaceTransformersEmbeddings } = require("@langchain/community/embeddings/hf_transformers");
const lancedb = require("@lancedb/lancedb");

// 添加日志函数
function logWorker(message, type = 'info') {
  const prefix = '[VectorWorker]';
  switch(type) {
    case 'error':
      console.error(`${prefix} Error:`, message);
      break;
    case 'warn':
      console.warn(`${prefix} Warning:`, message);
      break;
    default:
      console.log(`${prefix}`, message);
  }
}

// 移动 createEmbeddings 函数到这里
function createEmbeddings(embeddingConfig) {
  logWorker('Creating embeddings with config:', embeddingConfig);
  
  if (!embeddingConfig || !embeddingConfig.interfaceType) {
    logWorker('Using default HuggingFace model: BAAI/bge-small-zh-v1.5');
    return new HuggingFaceTransformersEmbeddings({
      model: "BAAI/bge-small-zh-v1.5",
      pretrainedOptions: { quantized: false }
    });
  }

  switch (embeddingConfig.interfaceType) {
    case 'openai':
      logWorker('Creating OpenAI embeddings');
      return new OpenAIEmbeddings({
        openAIApiKey: embeddingConfig.apiKey,
        modelName: embeddingConfig.model,
      });
      
    case 'ollama':
      logWorker('Creating Ollama embeddings');
      return new OllamaEmbeddings({
        baseUrl: embeddingConfig.baseUrl,
        model: embeddingConfig.model,
        requestOptions: {
          useMmap: embeddingConfig.useMmap,
          numThread: embeddingConfig.numThread,
          numGpu: embeddingConfig.numGpu,
        },
      });
      
    case 'huggingface':
      logWorker('Creating HuggingFace embeddings');
      return new HuggingFaceTransformersEmbeddings({
        model: embeddingConfig.model || "BAAI/bge-small-zh-v1.5",
        pretrainedOptions: { quantized: false }
      });
      
    default:
      logWorker('Using default HuggingFace model: BAAI/bge-small-zh-v1.5');
      return new HuggingFaceTransformersEmbeddings({
        model: "BAAI/bge-small-zh-v1.5",
        pretrainedOptions: { quantized: false }
      });
  }
}

async function initializeEnvironment(transformersPath) {
  try {
    logWorker('Initializing transformers environment...');
    const { env } = await import('@xenova/transformers');
    
    // 确保路径存在且有效
    if (!transformersPath) {
      throw new Error('Transformers path is not provided');
    }
    
    env.localModelPath = transformersPath;
    env.cacheDir = transformersPath;
    env.allowRemoteModels = false;
    env.useFSCache = true;
    env.allowLocalModels = true;
    
    logWorker('Transformers environment initialized successfully');
    return env;
  } catch (error) {
    logWorker(`Failed to initialize transformers environment: ${error.message}`, 'error');
    throw error;
  }
}

async function processDocuments(data) {
  const { docs, embeddingConfig, vectorStoreDirectory, transformersPath } = data;
  
  if (!docs || !docs.length) {
    throw new Error('No documents provided');
  }
  
  const noteId = docs[0].metadata.noteId;
  logWorker(`Starting processing for noteId: ${noteId}`);

  try {
    // 初始化环境
    await initializeEnvironment(transformersPath);
    
    // 创建 embeddings 实例
    logWorker('Creating embeddings instance...');
    const embeddings = createEmbeddings(embeddingConfig);
    
    // 连接数据库
    logWorker('Connecting to database...');
    const db = await lancedb.connect(vectorStoreDirectory);
    const table = await db.openTable("rag_vectors");
    
    // 发送进度更新
    parentPort.postMessage({ 
      type: 'progress',
      noteId,
      stage: 'embedding',
      message: '正在生成文档向量...'
    });

    // 分批处理文档
    const batchSize = 5;
    const batches = [];
    for (let i = 0; i < docs.length; i += batchSize) {
      batches.push(docs.slice(i, i + batchSize));
    }

    logWorker(`Processing ${batches.length} batches...`);
    let allVectors = [];
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      logWorker(`Processing batch ${i + 1}/${batches.length}`);
      
      const batchVectors = await embeddings.embedDocuments(
        batch.map(doc => doc.pageContent)
      );
      allVectors = allVectors.concat(batchVectors);

      parentPort.postMessage({
        type: 'progress',
        noteId,
        stage: 'embedding',
        progress: (i + 1) / batches.length,
        message: `处理进度: ${Math.round(((i + 1) / batches.length) * 100)}%`
      });
    }
    
    // 创建记录
    logWorker('Creating database records...');
    const records = docs.map((doc, index) => ({
      vector: allVectors[index],
      text: doc.pageContent,
      noteid: doc.metadata.noteId.toString(),
      source: doc.metadata.source,
      timestamp: doc.metadata.timestamp,
      chunkindex: doc.metadata.chunkIndex
    }));
    
    parentPort.postMessage({
      type: 'progress',
      noteId,
      stage: 'storing',
      message: '正在存储向量数据...'
    });

    // 添加到数据库
    await table.add(records);
    logWorker('Records added successfully');
    
    parentPort.postMessage({ 
      type: 'success',
      noteId,
      message: 'Documents added successfully'
    });

    // 添加正常退出处理
    process.exit(0);  // 使用 0 表示正常退出
  } catch (error) {
    logWorker(`Error processing documents: ${error.message}`, 'error');
    logWorker(error.stack, 'error');
    parentPort.postMessage({ 
      type: 'error',
      noteId,
      error: error.message,
      stack: error.stack
    });
    process.exit(1);  // 使用非零值表示错误退出
  }
}

// 错误处理
process.on('unhandledRejection', (error) => {
  logWorker('Unhandled rejection in worker:', 'error');
  logWorker(error.stack, 'error');
  parentPort.postMessage({
    type: 'error',
    error: error.message,
    stack: error.stack
  });
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  logWorker('Uncaught exception in worker:', 'error');
  logWorker(error.stack, 'error');
  parentPort.postMessage({
    type: 'error',
    error: error.message,
    stack: error.stack
  });
  process.exit(1);
});

// 监听消息
parentPort.on('message', async (data) => {
  try {
    await processDocuments(data);
  } catch (error) {
    logWorker(`Top-level error in worker: ${error.message}`, 'error');
    logWorker(error.stack, 'error');
    parentPort.postMessage({
      type: 'error',
      error: error.message,
      stack: error.stack
    });
    process.exit(1);
  }
});

logWorker('Worker initialized and ready');