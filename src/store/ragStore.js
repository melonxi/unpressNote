import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useNoteStore } from './noteStore'
import { useSettingsStore } from './settingsStore'
import { useGlobalStore } from './globalStore'
import { chunkTipTapDocument } from '@/rag/chunking/tiptapChunker'

export const useRagStore = defineStore('rag', () => {
  const noteStore = useNoteStore()
  const settingsStore = useSettingsStore()
  const globalStore = useGlobalStore()

  async function addDocumentToVectorStore(noteId) {
    if (!globalStore.isVectorStoreInitialized) {
      await globalStore.initializeVectorStores();
    }

    const noteContent = await noteStore.getNoteContent(noteId);
    if (!noteContent) {
      console.error(`Note content not found for noteId: ${noteId}`);
      return;
    }

    const chunks = chunkTipTapDocument(noteContent, {
      noteId,
      source: 'note',
      timestamp: Date.now(),
    });

    if (!chunks.length) {
      console.warn(`No indexable chunks found for noteId: ${noteId}`);
      return;
    }

    const docs = chunks.map(chunk => ({
      pageContent: chunk.pageContent,
      metadata: {
        noteId: chunk.metadata.noteId,
        chunkId: chunk.metadata.chunkId,
        chunkIndex: chunk.metadata.chunkIndex,
        headingPath: chunk.metadata.headingPath,
        blockType: chunk.metadata.blockType,
        tokenEstimate: chunk.metadata.tokenEstimate,
        contentHash: chunk.metadata.contentHash,
        source: chunk.metadata.source,
        timestamp: chunk.metadata.timestamp,
      },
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
  }
})
