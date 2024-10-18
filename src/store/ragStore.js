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

  function extractAllTextContent(node) {
    let textContent = '';

    if (Array.isArray(node)) {
      node.forEach(item => {
        textContent += extractAllTextContent(item);
      });
    } else if (typeof node === 'object' && node !== null) {
      if (node.type === 'text' && node.text) {
        textContent += node.text + ' ';
      } else if (node.content) {
        textContent += extractAllTextContent(node.content);
      }

      if (node.type === 'heading') {
        textContent += '\n';
      }
    }

    return textContent.trim();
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
    
    const extractedText = extractAllTextContent(noteContent);
    console.log('Extracted text content:', extractedText);
    
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 100,
      chunkOverlap: 10,
    });
    
    const docs = await splitter.createDocuments([extractedText], [{ 
      noteId, 
      source: 'your_app_name',
      timestamp: Date.now() // Add a timestamp for versioning
    }]);
    console.log('Created document chunks:', docs);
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
