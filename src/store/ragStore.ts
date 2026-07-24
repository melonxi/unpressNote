import { defineStore } from 'pinia'
import { useNoteStore } from './noteStore'
import { useSettingsStore } from './settingsStore'
import { useGlobalStore } from './globalStore'
import { chunkTipTapDocument } from '@/rag/chunking/tiptapChunker'
import { formatRagResultForDisplay } from './ragResultFormatting'
import type { RagIndexStatus } from '@/types/ipc'

interface RagChunkMetadata {
  noteId: string
  chunkId: string
  chunkIndex: number
  headingPath: string[]
  blockType: string
  tokenEstimate: number
  contentHash: string
  source: string
  timestamp: number
}

interface RagChunk {
  pageContent: string
  metadata: RagChunkMetadata
}

interface RagDocument {
  pageContent: string
  metadata: RagChunkMetadata
}

interface KnowledgeBaseNote {
  id: string
  title?: string
  content?: unknown
}

interface NoteStoreForRag {
  noteTreeMap?: Record<string, { title?: string }>
  getNoteContent(noteId: string): Promise<unknown>
  getKnowledgeBaseNotesWithContent(): Promise<KnowledgeBaseNote[]>
}

interface RagIndexWriteResult {
  indexedChunks?: number
  cachedChunks?: number
}

export interface RagRebuildSummary {
  totalNotes: number
  processedNotes: number
  indexedChunks: number
  cachedChunks: number
  failedNotes: number
  failures: Array<{ noteId: string; title: string | undefined; error: unknown }>
  currentNoteTitle: string | undefined
}

interface RagRebuildOptions {
  clearFirst?: boolean
  onProgress?: ((summary: RagRebuildSummary) => void) | null
  useCache?: boolean
}

interface RagQueryOptions extends Record<string, unknown> {
  returnTrace?: boolean
}

interface RagTraceResponse extends Record<string, unknown> {
  results?: unknown
}

type RagResultTuple = [unknown, unknown]

function toRagDocuments(chunks: RagChunk[]): RagDocument[] {
  return chunks.map((chunk) => ({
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

export const useRagStore = defineStore('rag', () => {
  const noteStore = useNoteStore() as NoteStoreForRag
  void useSettingsStore()
  const globalStore = useGlobalStore()

  async function addDocumentToVectorStore(noteId: string): Promise<void> {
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
    }) as RagChunk[]

    if (!chunks.length) {
      console.warn(`No indexable chunks found for noteId: ${noteId}`);
      return;
    }

    const docs = toRagDocuments(chunks)

    await window.electronAPI.addDocumentToVectorStore(docs)
  }

  async function createDocsForNote(note: KnowledgeBaseNote, timestamp = Date.now()): Promise<RagDocument[]> {
    const noteContent = note.content || await noteStore.getNoteContent(note.id)
    const noteTitle = note.title || 'note'
    const chunks = chunkTipTapDocument(noteContent, {
      noteId: note.id,
      source: noteTitle,
      timestamp,
    }) as RagChunk[]

    return toRagDocuments(chunks)
  }

  async function getRagIndexStatus(): Promise<RagIndexStatus> {
    return window.electronAPI.getRagIndexStatus()
  }

  async function rebuildRagIndex({
    clearFirst = false,
    onProgress = null,
    useCache = true,
  }: RagRebuildOptions = {}): Promise<RagRebuildSummary> {
    if (!globalStore.isVectorStoreInitialized || clearFirst) {
      if (clearFirst) {
        await window.electronAPI.deleteSavedRagIndex()
        globalStore.isVectorStoreInitialized = false
      }
      await globalStore.initializeVectorStores()
    }

    const notes = (await noteStore.getKnowledgeBaseNotesWithContent()) as KnowledgeBaseNote[]
    const summary: RagRebuildSummary = {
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
          const result = (useCache
            ? await window.electronAPI.addDocumentToVectorStoreCached(docs)
            : await window.electronAPI.addDocumentToVectorStore(docs)) as RagIndexWriteResult
          summary.indexedChunks += result.indexedChunks || docs.length
          summary.cachedChunks += result.cachedChunks || 0
        }
      } catch (error) {
        summary.failedNotes += 1
        summary.failures.push({
          noteId: note.id,
          title: note.title,
          error: (error as { message?: unknown }).message,
        })
      } finally {
        summary.processedNotes += 1
        onProgress?.({ ...summary })
      }
    }

    summary.currentNoteTitle = ''
    return summary
  }

  async function performRAG(
    queryOrQueries: string | string[],
    k = 5,
    noteId: string | null = null,
    options: RagQueryOptions = {},
  ): Promise<RagResultTuple[] | RagTraceResponse | string> {
    if (!globalStore.isVectorStoreInitialized) {
      console.log('Vector store not initialized. Initializing...');
      await globalStore.initializeVectorStores();
    }

    const queryDescription = Array.isArray(queryOrQueries)
      ? `${queryOrQueries.length} queries`
      : `"${queryOrQueries}"`
    console.log(`Performing RAG ${queryDescription} with k=${k}${noteId ? ` for noteId=${noteId}` : ''}`);

    console.time('similaritySearch');
    const response = (await window.electronAPI.performRAG(queryOrQueries, k, noteId, options)) as RagResultTuple[] | RagTraceResponse
    const results = Array.isArray(response) ? response : response?.results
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

    void processedResults.join('\n\n')

    //console.log('Combined results:', combinedResults);
    return options.returnTrace ? { ...response, results } : results;
    //return combinedResults;
  }

  async function removeDocumentFromVectorStore(noteId: string): Promise<void> {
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

  async function updateDocumentInVectorStore(noteId: string): Promise<void> {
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
    }) as RagChunk[]

    if (!chunks.length) {
      // Empty note: remove any previous vectors.
      await removeDocumentFromVectorStore(noteId);
      return;
    }

    const docs = toRagDocuments(chunks)

    if (typeof window.electronAPI.addDocumentToVectorStoreCached === 'function') {
      await window.electronAPI.addDocumentToVectorStoreCached(docs);
    } else {
      await window.electronAPI.addDocumentToVectorStore(docs);
    }
  }

  async function deleteSavedIndex(): Promise<void> {
    // 使用 IPC 调用主进程来删除保存的索引
    const result = await window.electronAPI.deleteSavedRagIndex()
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
