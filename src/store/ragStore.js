import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useNoteStore } from './noteStore'
import { useSettingsStore } from './settingsStore'
import { useGlobalStore } from './globalStore'
import { chunkTipTapDocument } from '@/rag/chunking/tiptapChunker'
import { formatRagResultForDisplay } from './ragResultFormatting'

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

    const noteTitle = noteStore.noteTreeMap?.[noteId]?.title || 'note'
    const chunks = chunkTipTapDocument(noteContent, {
      noteId,
      source: noteTitle,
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

  async function createDocsForNote(note, timestamp = Date.now()) {
    const noteContent = note.content || await noteStore.getNoteContent(note.id)
    const noteTitle = note.title || 'note'
    const chunks = chunkTipTapDocument(noteContent, {
      noteId: note.id,
      source: noteTitle,
      timestamp,
    })

    return chunks.map(chunk => ({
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
    }))
  }

  async function getRagIndexStatus() {
    return window.electronAPI.getRagIndexStatus()
  }

  async function rebuildRagIndex({ clearFirst = false, onProgress = null, useCache = true } = {}) {
    if (!globalStore.isVectorStoreInitialized || clearFirst) {
      if (clearFirst) {
        await window.electronAPI.deleteSavedRagIndex()
        globalStore.isVectorStoreInitialized = false
      }
      await globalStore.initializeVectorStores()
    }

    const notes = await noteStore.getKnowledgeBaseNotesWithContent()
    const summary = {
      totalNotes: notes.length,
      processedNotes: 0,
      indexedChunks: 0,
      cachedChunks: 0,
      failedNotes: 0,
      failures: [],
      currentNoteTitle: '',
    }

    onProgress?.({ ...summary })

    for (const note of notes) {
      summary.currentNoteTitle = note.title
      onProgress?.({ ...summary })

      try {
        const docs = await createDocsForNote(note)
        if (docs.length > 0) {
          const result = useCache
            ? await window.electronAPI.addDocumentToVectorStoreCached(docs)
            : await window.electronAPI.addDocumentToVectorStore(docs)
          summary.indexedChunks += result.indexedChunks || docs.length
          summary.cachedChunks += result.cachedChunks || 0
        }
      } catch (error) {
        summary.failedNotes += 1
        summary.failures.push({ noteId: note.id, title: note.title, error: error.message })
      } finally {
        summary.processedNotes += 1
        onProgress?.({ ...summary })
      }
    }

    summary.currentNoteTitle = ''
    return summary
  }

  async function performRAG(queryOrQueries, k = 5, noteId = null, options = {}) {
    if (!globalStore.isVectorStoreInitialized) {
      console.log('Vector store not initialized. Initializing...');
      await globalStore.initializeVectorStores();
    }

    const queryDescription = Array.isArray(queryOrQueries)
      ? `${queryOrQueries.length} queries`
      : `"${queryOrQueries}"`
    console.log(`Performing RAG ${queryDescription} with k=${k}${noteId ? ` for noteId=${noteId}` : ''}`);

    console.time('similaritySearch');
    const response = await window.electronAPI.performRAG(queryOrQueries, k, noteId, options);
    const results = Array.isArray(response) ? response : response?.results;
    console.timeEnd('similaritySearch');

    console.log('Raw results:', options.returnTrace ? response : results);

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
      return formatRagResultForDisplay(result);
    });

    const combinedResults = processedResults.join('\n\n');

    //console.log('Combined results:', combinedResults);
    return options.returnTrace ? { ...response, results } : results;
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
      throw error;
    }
  }

  async function updateDocumentInVectorStore(noteId) {
    // Prefer cached incremental write (add/replace by chunkId) instead of
    // whole-note delete-then-add, which loses rows if re-index fails mid-way.
    if (!globalStore.isVectorStoreInitialized) {
      await globalStore.initializeVectorStores();
    }

    const noteContent = await noteStore.getNoteContent(noteId);
    if (!noteContent) {
      console.error(`Note content not found for noteId: ${noteId}`);
      return;
    }

    const noteTitle = noteStore.noteTreeMap?.[noteId]?.title || 'note'
    const chunks = chunkTipTapDocument(noteContent, {
      noteId,
      source: noteTitle,
      timestamp: Date.now(),
    });

    if (!chunks.length) {
      // Empty note: remove any previous vectors.
      await removeDocumentFromVectorStore(noteId);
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

    if (typeof window.electronAPI.addDocumentToVectorStoreCached === 'function') {
      await window.electronAPI.addDocumentToVectorStoreCached(docs);
    } else {
      await window.electronAPI.addDocumentToVectorStore(docs);
    }
  }

  async function deleteSavedIndex() {
    // 使用 IPC 调用主进程来删除保存的索引
    const result = await window.electronAPI.deleteSavedIndex();
    console.log('Deleted saved index:', result);
    globalStore.isVectorStoreInitialized = false;
  }

  return {
    addDocumentToVectorStore,
    getRagIndexStatus,
    rebuildRagIndex,
    removeDocumentFromVectorStore,
    updateDocumentInVectorStore,
    performRAG,
    deleteSavedIndex,
  }
})
