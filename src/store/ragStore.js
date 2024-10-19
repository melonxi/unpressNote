import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useNoteStore } from './noteStore'
import { useSettingsStore } from './settingsStore'
import { RecursiveCharacterTextSplitter } from "langchain/text_splitter"

export const useRagStore = defineStore('rag', () => {
  const noteStore = useNoteStore() 
  const settingsStore = useSettingsStore()

  const isInitialized = ref(false)

  const currentEmbeddingProfile = computed(() => settingsStore.currentEmbeddingProfile)
  const currentRankerProfile = computed(() => settingsStore.currentRankerProfile)

  async function initializeVectorStore() {
    if (!isInitialized.value) {
      console.log('尚未初始化，开始尝试初始化,');
      try {
        console.log('当前的embedding配置:', currentEmbeddingProfile.value);
        const serializableConfig = {
          interfaceType: currentEmbeddingProfile.value.interfaceType,
          apiKey: currentEmbeddingProfile.value.apiKey,
          useMmap: currentEmbeddingProfile.value.useMmap,
          numThread: currentEmbeddingProfile.value.numThread,
          numGpu: currentEmbeddingProfile.value.numGpu,
        };

        // 根据interfaceType设置model和baseUrl
        if (currentEmbeddingProfile.value.interfaceType === 'ollama') {
          serializableConfig.model = currentEmbeddingProfile.value.ollama.model;
          serializableConfig.baseUrl = currentEmbeddingProfile.value.ollama.baseUrl;
        } else {
          serializableConfig.model = currentEmbeddingProfile.value.model;
          serializableConfig.baseUrl = currentEmbeddingProfile.value.baseUrl;
        }

        console.log('向主进程传递的参数:', serializableConfig);
        await window.electronAPI.initializeVectorStore(serializableConfig);
        isInitialized.value = true;
        console.log('获取到初始化信号:', isInitialized.value, "初始化完成");
      } catch (error) {
        console.error('向量存储初始化失败:', error);
        throw new Error(`Failed to initialize vector store: ${error.message}`);
      }
    }
  }

  function extractAllTextContent(node, depth = 0) {
    let result = [];
    if (Array.isArray(node)) {
      node.forEach(item => {
        result = result.concat(extractAllTextContent(item, depth));
      });
    } else if (typeof node === 'object' && node !== null) {
      if (node.type === 'heading') {
        const headingLevel = '#'.repeat(node.attrs.level);
        result.push({ type: 'heading', content: `${headingLevel} ${extractAllTextContent(node.content, depth + 1)[0].content}`, depth });
      } else if (node.type === 'paragraph' || node.type === 'bulletList' || node.type === 'orderedList') {
        result.push({ type: node.type, content: extractAllTextContent(node.content, depth + 1).map(item => item.content).join(' '), depth });
      } else if (node.type === 'text' && node.text) {
        result.push({ type: 'text', content: node.text, depth });
      } else if (node.content) {
        result = result.concat(extractAllTextContent(node.content, depth));
      }
    }

    return result;
  }

  function splitDocumentIntoChunks(structuredContent, maxChunkSize = 1000) {
    let chunks = [];
    let currentChunk = '';
    let currentHeadings = [];

    function addChunk() {
      if (currentChunk.trim()) {
        chunks.push(currentHeadings.join(' ') + '\n' + currentChunk.trim());
        currentChunk = '';
      }
    }

    structuredContent.forEach(item => {
      if (item.type === 'heading') {
        // Update current headings based on depth
        currentHeadings = currentHeadings.slice(0, item.depth - 1);
        currentHeadings[item.depth - 1] = item.content;
        currentChunk += item.content + '\n';
      } else if (item.type === 'paragraph') {
        // Add the previous chunk if it exists
        addChunk();
        // Start a new chunk with this paragraph
        currentChunk = item.content + '\n';
      } else {
        // For other types (like lists), just add to the current chunk
        currentChunk += item.content + '\n';
      }

      // If the current chunk exceeds maxChunkSize, add it and start a new one
      if (currentChunk.length > maxChunkSize) {
        addChunk();
      }
    });

    // Add any remaining content as the last chunk
    addChunk();

    return chunks;
  }

  async function addDocumentToVectorStore(noteId) {
    if (!isInitialized.value) {
      await initializeVectorStore();
    }
    
    const noteContent = noteStore.noteContents[noteId];
    if (!noteContent) {
      console.error(`Note content not found for noteId: ${noteId}`);
      return;
    }
    console.log('noteContent:', noteContent);
    const structuredContent = extractAllTextContent(noteContent);
    console.log('Structured content:', structuredContent);
    
    const chunks = splitDocumentIntoChunks(structuredContent);
    console.log('Created document chunks:', chunks);

    const docs = chunks.map((chunk, index) => ({
      pageContent: chunk,
      metadata: { 
        noteId, 
        source: 'your_app_name',
        timestamp: Date.now(),
        chunkIndex: index
      }
    }));

    await window.electronAPI.addDocumentToVectorStore(docs);
  }

  async function performRAG(query, k = 5) {
    if (!isInitialized.value) {
      console.log('Vector store not initialized. Initializing...');
      await initializeVectorStore();
    }
    
    console.log(`Performing RAG query: "${query}" with k=${k}`);
    
    console.time('similaritySearch');
    const results = await window.electronAPI.performRAG(query, k);
    console.timeEnd('similaritySearch');
    
    console.log('Raw results:', results);

    if (!Array.isArray(results)) {
      console.error('Expected results to be an array, but got:', typeof results);
      return 'Error: Unexpected result format from RAG query';
    }

    console.log(`Retrieved ${results.length} results:`);
    const processedResults = results.map((result, index) => {
      if (!Array.isArray(result) || result.length !== 2) {
        console.error(`Unexpected format for result ${index}:`, result);
        return `[Error: Invalid result format] Unable to process this result`;
      }
      const [document, score] = result;
      console.log(`Result ${index + 1}:`);
      console.log(`  Content: ${document.pageContent.substring(0, 100)}...`);
      console.log(`  Metadata:`, document.metadata);
      console.log(`  Score: ${score}`);
      return `[Score: ${score.toFixed(4)}] ${document.pageContent}`;
    });

    console.log('Current ranker profile:', currentRankerProfile.value);

    const combinedResults = processedResults.join('\n\n');
    
    console.log('Combined results:', combinedResults);
    return results;
    //return combinedResults;
  }

  async function removeDocumentFromVectorStore(noteId) {
    if (!isInitialized.value) {
      console.error('Vector store is not initialized');
      return;
    }
    
    try {
      // Assuming we add a new IPC handler for this operation
      await window.electronAPI.removeDocumentsFromVectorStore(noteId);
      console.log(`Documents for noteId ${noteId} removed from vector store`);
    } catch (error) {
      console.error('Error removing documents from vector store:', error);
    }
  }

  async function updateDocumentInVectorStore(noteId) {
    await removeDocumentFromVectorStore(noteId);
    await addDocumentToVectorStore(noteId);
  }

  async function saveVectorStore() {
    if (isInitialized.value) {
      // 使用 IPC 调用主进程来获取正确的路径和保存向量存储
      const result = await window.electronAPI.saveVectorStore();
      console.log('Vector store saved:', result);
    } else {
      console.error('Vector store is not initialized');
    }
  }

  async function loadVectorStore() {
    try {
      // 创建一个只包含必要、可序列化数据的配置对象
      const serializableConfig = {
        interfaceType: currentEmbeddingProfile.value.interfaceType,
        apiKey: currentEmbeddingProfile.value.apiKey,
        model: currentEmbeddingProfile.value.model,
        baseUrl: currentEmbeddingProfile.value.baseUrl,
        useMmap: currentEmbeddingProfile.value.useMmap,
        numThread: currentEmbeddingProfile.value.numThread,
        numGpu: currentEmbeddingProfile.value.numGpu,
      };

      const result = await window.electronAPI.loadVectorStore(serializableConfig);
      isInitialized.value = true;
      console.log('Vector store loaded:', result);
    } catch (error) {
      console.error('Error loading vector store:', error);
      isInitialized.value = false;
    }
  }

  async function deleteSavedIndex() {
    // 使用 IPC 调用主进程来删除保存的索引
    const result = await window.electronAPI.deleteSavedIndex();
    console.log('Deleted saved index:', result);
    isInitialized.value = false;
  }

  return {
    initializeVectorStore,
    addDocumentToVectorStore,
    performRAG,
    removeDocumentFromVectorStore,
    updateDocumentInVectorStore,
    saveVectorStore,
    loadVectorStore,
    deleteSavedIndex,
    extractAllTextContent,
  }
})
