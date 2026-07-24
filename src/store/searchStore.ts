import { defineStore } from 'pinia'
import { useNoteStore } from './noteStore'
import FlexSearch from 'flexsearch'
import { ref, computed } from 'vue'

interface TipTapNode {
  type?: string
  text?: string
  content?: TipTapNode[]
}

interface SearchableNote {
  id: string
  title: string
  is_trash: boolean
  updated_at: string
}

interface NoteStoreForSearch {
  noteTreeMap: Record<string, SearchableNote>
  getNoteContent(noteId: string): Promise<TipTapNode | null | undefined>
}

type SearchMatchType = 'title' | 'content' | 'both'

interface SearchMatch {
  id: string
  score: number
  matchType: SearchMatchType
}

interface SearchResult extends SearchMatch {
  note: SearchableNote | undefined
  preview: string
}

interface SearchOptions {
  limit?: number
}

export const useSearchStore = defineStore('search', () => {
  const noteStore = useNoteStore() as NoteStoreForSearch
  
  // 标题索引 - 常驻内存
  const titleIndex = new FlexSearch.Index({
    preset: 'performance',
    tokenize: 'forward'
  })
  
  // 内容索引 - 增量构建
  const contentIndex = new FlexSearch.Index({
    preset: 'match',
    tokenize: 'full'
  })
  
  // 索引状态管理
  const indexedNotes = ref(new Set<string>())
  const indexingQueue = ref<string[]>([])
  const isIndexing = ref(false)

  // 添加一个新的 Map 来跟踪索引时间
  const lastIndexedTime = ref(new Map<string, string>())

  // 初始化索引
  const initializeIndex = async (): Promise<void> => {
    // 1. 首先索引所有笔记的标题
    Object.values(noteStore.noteTreeMap).forEach(note => {
      if (!note.is_trash) {
        titleIndex.update(note.id, note.title)
        lastIndexedTime.value.set(note.id, note.updated_at)
      }
    })

    // 2. 开始增量索引内容
    await scheduleContentIndexing()
  }

  // 增量索引内容
  const scheduleContentIndexing = async (): Promise<void> => {
    const notesToIndex = Object.values(noteStore.noteTreeMap)
      .filter(note => {
        if (note.is_trash) return false
        
        const lastIndexed = lastIndexedTime.value.get(note.id)
        // 如果笔记从未被索引，或者上次索引后有更新，则需要重新索引
        return !lastIndexed || lastIndexed < note.updated_at
      })
      .map(note => note.id)

    if (notesToIndex.length > 0) {
      indexingQueue.value.push(...notesToIndex)
      console.log("indexingQueue", indexingQueue.value)
      processIndexQueue()
    }
  }

  // 处理索引队列
  const processIndexQueue = async (): Promise<void> => {
    if (isIndexing.value || indexingQueue.value.length === 0) return

    isIndexing.value = true
    const BATCH_SIZE = 5

    try {
      while (indexingQueue.value.length > 0) {
        const batch = indexingQueue.value.splice(0, BATCH_SIZE)
        await Promise.all(batch.map(async (noteId) => {
          const content = await noteStore.getNoteContent(noteId)
          const textContent = extractTextFromTiptap(content)
          contentIndex.update(noteId, textContent)
          indexedNotes.value.add(noteId)
          // 记录索引时间
          lastIndexedTime.value.set(noteId, noteStore.noteTreeMap[noteId]!.updated_at)
        }))
        
        await new Promise(resolve => setTimeout(resolve, 0))
      }
    } finally {
      isIndexing.value = false
    }
  }

  // 从 Tiptap JSON 提取文本
  function extractTextFromTiptap(json: TipTapNode | null | undefined): string {
    if (!json || !json.content) return ''
    
    let text = ''
    const traverse = (nodes: TipTapNode[]) => {
      for (const node of nodes) {
        if (node.type === 'text') {
          text += node.text + ' '
        } else if (node.content) {
          traverse(node.content)
        }
      }
    }
    
    traverse(json.content)
    console.log("索引机制提取文本", text.trim())
    return text.trim()
  }

  // 搜索实现
  const search = async (
    query: string,
    options: SearchOptions = { limit: 20 },
  ): Promise<Array<Promise<SearchResult>>> => {
    const results = new Map<string, SearchMatch>()

    // 1. 搜索标题（同步）
    const titleResults = titleIndex.search(query, { limit: options.limit }) as string[]
    titleResults.forEach((id) => {
      results.set(id, { id, score: 1, matchType: 'title' })
    })

    // 2. 搜索已索引的内容（同步）
    const contentResults = contentIndex.search(query, { limit: options.limit }) as string[]
    contentResults.forEach((id) => {
      const existing = results.get(id)
      if (existing) {
        existing.score += 0.5
        existing.matchType = 'both'
      } else {
        results.set(id, { id, score: 0.5, matchType: 'content' })
      }
    })

    // 3. 处理未索引内容（异步，但不阻塞结果）
    const unindexedNotes = Object.values(noteStore.noteTreeMap)
      .filter(note => !note.is_trash && !indexedNotes.value.has(note.id))
    
    if (unindexedNotes.length > 0) {
      scheduleContentIndexing()
    }

    // 4. 格式化结果
    return Array.from(results.values())
      .sort((a, b) => b.score - a.score)
      .map(async (result) => ({
        ...result,
        note: noteStore.noteTreeMap[result.id],
        preview: await generatePreview(result.id, query)
      }))
  }

  // 生成预览文本
  const generatePreview = async (noteId: string, query: string): Promise<string> => {
    const content = await noteStore.getNoteContent(noteId)
    const text = extractTextFromTiptap(content)
    
    const index = text.toLowerCase().indexOf(query.toLowerCase())
    if (index === -1) return text.slice(0, 100) + '...'
    
    const start = Math.max(0, index - 50)
    const end = Math.min(text.length, index + query.length + 50)
    let preview = text.slice(start, end)
    
    if (start > 0) preview = '...' + preview
    if (end < text.length) preview += '...'
    
    return preview
  }

  // 监听笔记更新
  const handleNoteUpdate = async (noteId: string, field: string, content: unknown): Promise<void> => {
    console.log("handleNoteUpdate", noteId, field, content) 
    if (field === 'title') {
      console.log("更新标题索引", noteId, content)
      titleIndex.update(noteId, content as string)
    } else if (field === 'content') {
      const document = content as TipTapNode | null | undefined
      console.log("更新内容索引", noteId, extractTextFromTiptap(document))
      contentIndex.update(noteId, extractTextFromTiptap(document))
      // 更新索引时间
      lastIndexedTime.value.set(noteId, noteStore.noteTreeMap[noteId]!.updated_at)
      indexedNotes.value.add(noteId)
    }
  }
  // 添加新的方法来重新索引最近更新的笔记
  const reindexUpdatedNotes = async (): Promise<void> => {
    console.log("reindexUpdatedNotes")
    const notesToIndex = Object.values(noteStore.noteTreeMap)
      .filter(note => !note.is_trash)
    
    // 更新所有标题索引
    notesToIndex.forEach(note => {
      console.log("更新标题索引", note.id, note.title)
      titleIndex.update(note.id, note.title)
    })
  
    // 更新内容索引
    const notesNeedingUpdate = notesToIndex.filter(note => {
      const lastIndexed = lastIndexedTime.value.get(note.id)
      return !lastIndexed || lastIndexed < note.updated_at
    }).map(note => note.id)

    if (notesNeedingUpdate.length > 0) {
      indexingQueue.value.push(...notesNeedingUpdate)
      await processIndexQueue()
    }
  }

  return {
    search,
    initializeIndex,
    handleNoteUpdate,
    reindexUpdatedNotes,
    isIndexing: computed(() => isIndexing.value)
  }
})
