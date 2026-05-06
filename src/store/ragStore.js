import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useNoteStore } from './noteStore'
import { useSettingsStore } from './settingsStore'
import { useGlobalStore } from './globalStore'

export const useRagStore = defineStore('rag', () => {
  const noteStore = useNoteStore() 
  const settingsStore = useSettingsStore()
  const globalStore = useGlobalStore()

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

  function splitDocumentIntoChunks(structuredContent, maxChunkSize = 200) {
    let chunks = [];
    let currentChunk = '';
    let currentHeadings = [];
    let lastHeadingDepth = 0;

    function addChunk(forceNewChunk = false) {
      if (currentChunk.trim()) {
        const fullChunk = currentHeadings.join('\n') + '\n' + currentChunk.trim();
        chunks.push(fullChunk);
        if (forceNewChunk) {
          currentChunk = '';
        }
      }
    }

    structuredContent.forEach(item => {
      if (item.type === 'heading') {
        // 如果遇到新的标题，且不是子标题，则强制创建新的块
        if (item.depth <= lastHeadingDepth) {
          addChunk(true);
        }
        
        // 更新当前标题层级
        currentHeadings = currentHeadings.slice(0, item.depth - 1);
        currentHeadings[item.depth - 1] = item.content;
        lastHeadingDepth = item.depth;
        
        currentChunk += item.content + '\n';
      } else {
        currentChunk += item.content + '\n';
      }

      // 如果当前块超过最大大小，添加到chunks并开始新的块
      if (currentChunk.length > maxChunkSize) {
        addChunk(true);
      }
    });

    // 添加最后剩余的内容
    addChunk();

    return chunks;
  }

  async function addDocumentToVectorStore(noteId) {
    if (!globalStore.isVectorStoreInitialized) {
      await globalStore.initializeVectorStores();
    }
    
    const noteContent = await noteStore.getNoteContent(noteId);
    if (!noteContent) {
      console.error(`Note content not found for noteId: ${noteId}`);
      return;
    }
    console.log('从noteStore.getNoteContent获取的noteContent:', noteContent);
    const structuredContent = extractAllTextContent(noteContent);
    console.log('前处理机制提取的文本:', structuredContent);
    
    const chunks = splitDocumentIntoChunks(structuredContent);
    console.log('创建的文档块:', chunks);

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

  async function performRAG(query, k = 5, noteId = null) {
    if (!globalStore.isVectorStoreInitialized) {
      console.log('Vector store not initialized. Initializing...');
      await globalStore.initializeVectorStores();
    }
    
    console.log(`Performing RAG query: "${query}" with k=${k}${noteId ? ` for noteId=${noteId}` : ''}`);
    
    console.time('similaritySearch');
    const results = await window.electronAPI.performRAG(query, k, noteId);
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
      return `[Score: ${score.toFixed(4)}] ${document.pageContent}`;
    });

    const combinedResults = processedResults.join('\n\n');
    
    //console.log('Combined results:', combinedResults);
    return results;
    //return combinedResults;
  }

  async function removeDocumentFromVectorStore(noteId) {
    if (!globalStore.isVectorStoreInitialized) {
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

  async function deleteSavedIndex() {
    // 使用 IPC 调用主进程来删除保存的索引
    const result = await window.electronAPI.deleteSavedIndex();
    console.log('Deleted saved index:', result);
    globalStore.isVectorStoreInitialized = false;
  }

  return {
    addDocumentToVectorStore,
    removeDocumentFromVectorStore,
    updateDocumentInVectorStore,
    performRAG,
    deleteSavedIndex,
    extractAllTextContent,
  }
})
