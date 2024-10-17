import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

import { useNoteStore } from './noteStore'
import { useSettingsStore } from './settingsStore'


import { OpenAIEmbeddings } from "@langchain/openai";
import { OllamaEmbeddings } from "@langchain/ollama";

import { RecursiveCharacterTextSplitter } from "langchain/text_splitter"
import { Chroma } from "@langchain/community/vectorstores/chroma"
import { HNSWLib } from "@langchain/community/vectorstores/hnswlib";
import { SaveableVectorStore } from "@langchain/core/vectorstores";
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

      if (currentEmbeddingProfile.value.provider === 'openai') {
        embeddings = new OpenAIEmbeddings({
          openAIApiKey: currentEmbeddingProfile.value.apiKey,
        })
      } else if (currentEmbeddingProfile.value.provider === 'ollama') {
        console.log('Using Ollama embeddings with config:', {
          baseUrl: currentEmbeddingProfile.value.ollama.baseUrl,
          model: currentEmbeddingProfile.value.ollama.model,
          requestOptions: {
            useMmap: currentEmbeddingProfile.value.ollama.useMmap,
            numThread: currentEmbeddingProfile.value.ollama.numThread,
            numGpu: currentEmbeddingProfile.value.ollama.numGpu,
          },
        });

        embeddings = new OllamaEmbeddings({
          baseUrl: currentEmbeddingProfile.value.ollama.baseUrl,
          model: currentEmbeddingProfile.value.ollama.model,
          requestOptions: {
            useMmap: currentEmbeddingProfile.value.ollama.useMmap,
            numThread: currentEmbeddingProfile.value.ollama.numThread,
            numGpu: currentEmbeddingProfile.value.ollama.numGpu,
          },
        });

        // Test the embeddings
        try {
          console.log('Testing Ollama embeddings...');
          const text = "LangChain is the framework for building context-aware reasoning applications, 干扰内容：我是zzz";
          console.log('测试嵌入文档:', text);
          const testVectorStore = await MemoryVectorStore.fromDocuments(
            [{ pageContent: text, metadata: {} }],
            embeddings
          );
          console.log('测试向量存储:',testVectorStore.memoryVectors);
          const testRetriever = testVectorStore.asRetriever(1);
          console.log('测试检索器:', testRetriever);
          const retrievedDocuments = await testRetriever.invoke("What is LangChain?");
          console.log('测试检索结果:', retrievedDocuments);
          console.log('测试检索结果内容:', retrievedDocuments[0].pageContent);
        } catch (error) {
          console.error('Error testing Ollama embeddings:', error);
          throw new Error(`Failed to initialize Ollama embeddings: ${error.message}`);
        }
      } else {
        throw new Error('Unsupported embedding provider')
      }
      
      // Use MemoryVectorStore
      vectorStore.value = new MemoryVectorStore(embeddings);
      
      isInitialized.value = true
    }
  }

  // 提取所有文本内容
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
      chunkSize: 100,
      chunkOverlap: 10,
    });
    
    const docs = await splitter.createDocuments([extractedText], [{ noteId, source: 'your_app_name' }]);
    console.log('Created document chunks:', docs);
    await vectorStore.value.addDocuments(docs);
    }

  // 执行 RAG 查询
  async function performRAG(query, k = 5) {
    if (!isInitialized.value) await initializeVectorStore()
    
    const filter = { source: 'your_app_name' }
    const results = await vectorStore.value.similaritySearch(query, k, filter)
    
    // 使用 settingsStore.currentRankerProfile 进行排序（如果需要）
    // ...

    return results.map(doc => doc.pageContent).join('\n')
  }

  async function removeDocumentFromVectorStore(noteId) {
    if (!isInitialized.value) await initializeVectorStore();
    // MemoryVectorStore doesn't support direct deletion, so we need to recreate the store
    const allDocs = await vectorStore.value.memoryVectors;
    const filteredDocs = allDocs.filter(doc => doc.metadata.noteId !== noteId);
    vectorStore.value = await MemoryVectorStore.fromDocuments(filteredDocs, vectorStore.value.embeddings);
  }

  async function updateDocumentInVectorStore(noteId) {
    await removeDocumentFromVectorStore(noteId);
    await addDocumentToVectorStore(noteId);
  }

  return {
    initializeVectorStore,
    addDocumentToVectorStore,
    performRAG,
    removeDocumentFromVectorStore,
    updateDocumentInVectorStore,
  }
})
