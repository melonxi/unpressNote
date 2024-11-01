import { defineStore } from 'pinia'
import { useNoteStore } from './noteStore'
import FlexSearch from 'flexsearch'
import { ref, computed } from 'vue'

export const useSearchStore = defineStore('search', () => {
  const noteStore = useNoteStore()
  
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
  const indexedNotes = ref(new Set())
  const indexingQueue = ref([])
  const isIndexing = ref(false)

  // 初始化索引
  async function initializeIndex() {
    // 1. 首先索引所有笔记的标题
    Object.values(noteStore.noteTreeMap).forEach(note => {
      if (!note.is_trash) {
        titleIndex.add(note.id, note.title)
      }
    })

    // 2. 开始增量索引内容
    await scheduleContentIndexing()
  }

  // 增量索引内容
  async function scheduleContentIndexing() {
    const notesToIndex = Object.values(noteStore.noteTreeMap)
      .filter(note => !note.is_trash && !indexedNotes.value.has(note.id))
      .map(note => note.id)

    indexingQueue.value.push(...notesToIndex)
    processIndexQueue()
  }

  // 处理索引队列
  async function processIndexQueue() {
    if (isIndexing.value || indexingQueue.value.length === 0) return

    isIndexing.value = true
    const BATCH_SIZE = 5

    try {
      while (indexingQueue.value.length > 0) {
        const batch = indexingQueue.value.splice(0, BATCH_SIZE)
        await Promise.all(batch.map(async noteId => {
          const content = await noteStore.getNoteContent(noteId)
          const textContent = extractTextFromTiptap(content)
          contentIndex.add(noteId, textContent)
          indexedNotes.value.add(noteId)
        }))
        
        // 给其他任务执行的机会
        await new Promise(resolve => setTimeout(resolve, 0))
      }
    } finally {
      isIndexing.value = false
    }
  }

  // 从 Tiptap JSON 提取文本
  function extractTextFromTiptap(json) {
    if (!json || !json.content) return ''
    
    let text = ''
    const traverse = (nodes) => {
      for (const node of nodes) {
        if (node.type === 'text') {
          text += node.text + ' '
        } else if (node.content) {
          traverse(node.content)
        }
      }
    }
    
    traverse(json.content)
    return text.trim()
  }

  // 搜索实现
  async function search(query, options = { limit: 20 }) {
    const results = new Map()

    // 1. 搜索标题（同步）
    const titleResults = titleIndex.search(query, { limit: options.limit })
    titleResults.forEach(id => {
      results.set(id, { id, score: 1, matchType: 'title' })
    })

    // 2. 搜索已索引的内容（同步）
    const contentResults = contentIndex.search(query, { limit: options.limit })
    contentResults.forEach(id => {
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
      .map(result => ({
        ...result,
        note: noteStore.noteTreeMap[result.id],
        preview: await generatePreview(result.id, query)
      }))
  }

  // 生成预览文本
  async function generatePreview(noteId, query) {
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
  async function handleNoteUpdate(noteId, field, content) {
    if (field === 'title') {
      titleIndex.update(noteId, content)
    } else if (field === 'content') {
      contentIndex.update(noteId, extractTextFromTiptap(content))
      indexedNotes.value.add(noteId)
    }
  }

  return {
    search,
    initializeIndex,
    handleNoteUpdate
  }
})
