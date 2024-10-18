import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

import { useNoteStore } from './noteStore'
import { useSettingsStore } from './settingsStore'

import { OpenAIEmbeddings } from "@langchain/openai";
import { OllamaEmbeddings } from "@langchain/ollama";

import { RecursiveCharacterTextSplitter } from "langchain/text_splitter"
import { MemoryVectorStore } from "langchain/vectorstores/memory";

export const useRagStore = defineStore('rag', () => {
  const noteStore = useNoteStore()
  const settingsStore = useSettingsStore()

  const vectorStore = ref(null)
  const isInitialized = ref(false)

  const currentEmbeddingProfile = computed(() => settingsStore.currentEmbeddingProfile)
  const currentRankerProfile = computed(() => settingsStore.currentRankerProfile)

  // 初始化向量存储
  async function initializeVectorStore() {
    if (!isInitialized.value) {
      let embeddings;
      
      console.log('Initializing vector store with profile:', currentEmbeddingProfile.value);

      try {
        if (currentEmbeddingProfile.value.interfaceType === 'openai') {
          embeddings = new OpenAIEmbeddings({
            openAIApiKey: currentEmbeddingProfile.value.apiKey,
            modelName: currentEmbeddingProfile.value.model,
          });
        } else if (currentEmbeddingProfile.value.interfaceType === 'ollama') {
          embeddings = new OllamaEmbeddings({
            baseUrl: currentEmbeddingProfile.value.ollama.baseUrl,
            model: currentEmbeddingProfile.value.ollama.model,
            requestOptions: {
              useMmap: currentEmbeddingProfile.value.ollama.useMmap,
              numThread: currentEmbeddingProfile.value.ollama.numThread,
              numGpu: currentEmbeddingProfile.value.ollama.numGpu,
            },
          });
        } else {
          throw new Error('Unsupported embedding interface type');
        }

        // Initialize MemoryVectorStore with a small test document
        vectorStore.value = await MemoryVectorStore.fromTexts(
          ["This is a test document for initialization"],
          [{ source: "test" }],
          embeddings
        );
        
        isInitialized.value = true;
        console.log('Vector store initialized successfully');
      } catch (error) {
        console.error('Error initializing vector store:', error);
        throw new Error(`Failed to initialize vector store: ${error.message}`);
      }
    }
  }

  // 将笔记内容添加到向量存储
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
      chunkSize: 1000,
      chunkOverlap: 100,
    });
    
    const docs = await splitter.createDocuments([extractedText], [{ noteId, source: 'your_app_name' }]);
    console.log('Created document chunks:', docs);
    await vectorStore.value.addDocuments(docs);
  }

  // 执行 RAG 查询
  async function performRAG(query, k = 5) {
    if (!isInitialized.value) {
      console.log('Vector store not initialized. Initializing...');
      await initializeVectorStore();
    }
    
    console.log(`Performing RAG query: "${query}" with k=${k}`);
    
    console.time('similaritySearch');
    const results = await vectorStore.value.similaritySearch(query, k);
    console.timeEnd('similaritySearch');
    
    console.log(`Retrieved ${results.length} results:`);
    results.forEach((doc, index) => {
      console.log(`Result ${index + 1}:`);
      console.log(`  Content: ${doc.pageContent.substring(0, 50)}...`);
      console.log(`  Metadata:`, doc.metadata);
    });

    console.log('Current ranker profile:', currentRankerProfile.value);

    const combinedResults = results.map(doc => doc.pageContent).join('\n');
    console.log('Combined results length:', combinedResults.length);

    return combinedResults;
  }

  async function removeDocumentFromVectorStore(noteId) {
    if (!isInitialized.value) await initializeVectorStore();
    // MemoryVectorStore doesn't have a direct method to remove documents
    // We need to recreate the store without the removed document
    const allDocs = await vectorStore.value.similaritySearch("", 1000000);
    const filteredDocs = allDocs.filter(doc => doc.metadata.noteId !== noteId);
    vectorStore.value = await MemoryVectorStore.fromDocuments(filteredDocs, vectorStore.value.embeddings);
  }

  async function updateDocumentInVectorStore(noteId) {
    await removeDocumentFromVectorStore(noteId);
    await addDocumentToVectorStore(noteId);
  }

  // 保存向量存储到文件 (需要修改为适合前端的方法)
  async function saveVectorStore() {
    if (isInitialized.value) {
      // Convert vector store to a serializable format
      const serializedStore = JSON.stringify(vectorStore.value.memoryVectors);
      // Save to localStorage or IndexedDB
      localStorage.setItem('vectorStore', serializedStore);
      console.log('Vector store saved to localStorage');
    } else {
      console.error('Vector store is not initialized');
    }
  }

  // 从文件加载向量存储 (需要修改为适合前端的方法)
  async function loadVectorStore() {
    const serializedStore = localStorage.getItem('vectorStore');
    if (serializedStore) {
      const memoryVectors = JSON.parse(serializedStore);
      const embeddings = new OpenAIEmbeddings(); // Or use the current embedding profile
      vectorStore.value = new MemoryVectorStore(embeddings, { memoryVectors });
      isInitialized.value = true;
      console.log('Vector store loaded from localStorage');
    } else {
      console.log('No saved vector store found');
    }
  }

  // 删除保存的索引
  async function deleteSavedIndex() {
    localStorage.removeItem('vectorStore');
    console.log('Deleted saved index from localStorage');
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
  }
})
