const { parentPort } = require('worker_threads');
const { createOllamaEmbeddings } = require('../embedding/ollamaEmbeddings');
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
  return createOllamaEmbeddings(embeddingConfig);
}

async function processDocuments(data) {
  const { docs, embeddingConfig, vectorStoreDirectory } = data;
  
  if (!docs || !docs.length) {
    throw new Error('No documents provided');
  }
  
  const noteId = docs[0].metadata.noteId;
  logWorker(`Starting processing for noteId: ${noteId}`);

  try {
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
      chunkindex: doc.metadata.chunkIndex,
      chunkid: doc.metadata.chunkId,
      headingpath: Array.isArray(doc.metadata.headingPath) ? doc.metadata.headingPath : [],
      blocktype: doc.metadata.blockType,
      tokenestimate: doc.metadata.tokenEstimate,
      contenthash: doc.metadata.contentHash,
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
