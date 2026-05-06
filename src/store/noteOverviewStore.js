import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref, watch } from 'vue'
import { useAIStore } from './aiChatStore'

const db = new Dexie('NoteOverviewDB')
db.version(2).stores({
  noteOverviews: '++id, noteId, summary, keywords, flashcards'
})

// Remove or comment out the event listeners if they're not needed
// db.on('ready', () => console.log('NoteOverviewDB is ready'))
// db.on('versionchange', () => console.log('NoteOverviewDB version changed'))
// db.on('populate', () => console.log('NoteOverviewDB is being populated'))

export const useNoteOverviewStore = defineStore('noteOverview', () => {
  const noteOverviews = ref([])
  const currentNoteId = ref(null)
  const aiStore = useAIStore()
  const generatedFlashcardsMap = ref({})
  const generatedSummariesMap = ref({})

  async function fetchNoteOverviews() {
    try {
      noteOverviews.value = await db.noteOverviews.toArray()
      //console.log('Retrieved note overviews:', noteOverviews.value)
    } catch (error) {
      console.error('Failed to fetch note overviews:', error)
      throw error
    }
  }

  async function addOrUpdateNoteOverview(noteId, summary, flashcards = []) {
    try {
      const serializableFlashcards = flashcards.map(fc => ({
        id: fc.id,
        question: fc.question,
        answer: fc.answer
      }));
      const overviewData = { noteId, summary, flashcards: serializableFlashcards };
      
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(existingOverview.id, overviewData)
        console.log('Updated note overview in database:', overviewData)
      } else {
        const id = await db.noteOverviews.add(overviewData)
        console.log('Added new note overview to database:', { id, ...overviewData })
      }
      
      const index = noteOverviews.value.findIndex(no => no.noteId === noteId)
      if (index !== -1) {
        noteOverviews.value[index] = { ...noteOverviews.value[index], ...overviewData }
      } else {
        noteOverviews.value.push(overviewData)
      }
      console.log('Updated note overview:', overviewData)
    } catch (error) {
      console.error('Failed to add or update note overview:', error)
      console.error('Error details:', error.message, error.stack)
      throw error
    }
  }

  async function getNoteOverview(noteId) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      return overview
    } catch (error) {
      console.error('Failed to get note overview:', error)
      throw error
    }
  }

  async function deleteNoteOverview(noteId) {
    try {
      await db.noteOverviews.where({ noteId }).delete()
      noteOverviews.value = noteOverviews.value.filter(no => no.noteId !== noteId)
      console.log('Deleted note overview:', noteId)
    } catch (error) {
      console.error('Failed to delete note overview:', error)
      throw error
    }
  }

  function setCurrentNoteId(noteId) {
    currentNoteId.value = noteId
  }

  // Flashcards methods
  async function addFlashcard(noteId, flashcard) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      const newFlashcard = { 
        id: Date.now(),
        question: flashcard.question,
        answer: flashcard.answer
      }
      
      if (overview) {
        const currentFlashcards = Array.isArray(overview.flashcards) ? overview.flashcards : []
        const updatedFlashcards = [newFlashcard, ...currentFlashcards] // 将新闪卡添加到数组开头
        await addOrUpdateNoteOverview(noteId, overview.summary || '', updatedFlashcards)
        console.log('Added flashcard to existing note:', noteId)
      } else {
        await addOrUpdateNoteOverview(noteId, '', [newFlashcard])
        console.log('Created new overview and added flashcard to note:', noteId)
      }
    } catch (error) {
      console.error('Failed to add flashcard:', error)
      throw error
    }
  }

  async function removeFlashcard(noteId, flashcardId) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const updatedFlashcards = overview.flashcards.filter(f => f.id !== flashcardId)
        await db.noteOverviews.update(overview.id, { flashcards: updatedFlashcards })
        const index = noteOverviews.value.findIndex(no => no.id === overview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, flashcards: updatedFlashcards }
        }
        console.log('Removed flashcard:', flashcardId, 'from note:', noteId)
      }
    } catch (error) {
      console.error('Failed to remove flashcard:', error)
      throw error
    }
  }

  async function updateFlashcard(noteId, flashcardId, updatedFlashcard) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const updatedFlashcards = overview.flashcards.map(f => 
          f.id === flashcardId ? { ...f, ...updatedFlashcard } : f
        )
        await db.noteOverviews.update(overview.id, { flashcards: updatedFlashcards })
        const index = noteOverviews.value.findIndex(no => no.id === overview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, flashcards: updatedFlashcards }
        }
        console.log('Updated flashcard:', flashcardId, 'in note:', noteId)
      }
    } catch (error) {
      console.error('Failed to update flashcard:', error)
      throw error
    }
  }

  async function setFlashcards(noteId, flashcards) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        await db.noteOverviews.update(overview.id, { flashcards })
        const index = noteOverviews.value.findIndex(no => no.id === overview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, flashcards }
        }
        console.log('Updated flashcards for note:', noteId)
      } else {
        // 如果概览不存在，创建一个新的
        await addOrUpdateNoteOverview(noteId, '', [], flashcards)
      }
    } catch (error) {
      console.error('Failed to set flashcards:', error)
      throw error
    }
  }

  async function generateFlashcards(noteId, docContent, count = 3, existingFlashcards = []) {
    try {
      const existingFlashcardsString = existingFlashcards.map(fc => 
        `问题：${fc.question}\n答案：${fc.answer}`
      ).join('\n\n');

      const prompt = `根据以下文档内容务必生成 ${count} 张闪卡。每张闪卡应包含一个问题和相应的答案。请确保生成的闪卡与已存在的闪卡不重复。请以JSON格式返回结果，格式为：[{"question": "问题1", "answer": "答案1"}, {"question": "问题2", "answer": "答案2"}, ...]

文档内容：
${docContent}

已存在的闪卡（请勿重复生成这些内容）：
${existingFlashcardsString}

请生成与上述内容不重复的新闪卡。`

      const { response } = await aiStore.singleTurnConversation(prompt)
      
      let newFlashcards
      try {
        const cleanedResponse = response.replace(/```json\n|\n```/g, '').trim()
        newFlashcards = JSON.parse(cleanedResponse).map(fc => ({ ...fc, id: Date.now() + Math.random() }))
        
        // 获取现有的候选闪卡
        const currentGeneratedFlashcards = generatedFlashcardsMap.value[noteId] || []
        // 将新生成的闪卡追加到现有候选闪卡后面
        setGeneratedFlashcards(noteId, [...currentGeneratedFlashcards, ...newFlashcards])
      } catch (error) {
        console.error('解析AI响应失败:', error)
        throw new Error('生成的闪卡格式不正确')
      }

      if (!Array.isArray(newFlashcards) || newFlashcards.length === 0) {
        throw new Error('未能生成有效的闪卡')
      }

      return newFlashcards
    } catch (error) {
      console.error('生成闪卡失败:', error)
      throw error
    }
  }

  function getGeneratedFlashcards(noteId) {
    return generatedFlashcardsMap.value[noteId] || []
  }

  function setGeneratedFlashcards(noteId, flashcards) {
    generatedFlashcardsMap.value[noteId] = flashcards
  }

  function removeGeneratedFlashcard(noteId, flashcardId) {
    if (generatedFlashcardsMap.value[noteId]) {
      generatedFlashcardsMap.value[noteId] = generatedFlashcardsMap.value[noteId].filter(f => f.id !== flashcardId)
    }
  }

  function clearGeneratedFlashcards(noteId) {
    if (noteId) {
      delete generatedFlashcardsMap.value[noteId]
    } else {
      generatedFlashcardsMap.value = {}
    }
  }

  function getGeneratedSummary(noteId) {
    return generatedSummariesMap.value[noteId] || ''
  }

  function setGeneratedSummary(noteId, summary) {
    generatedSummariesMap.value[noteId] = summary
  }

  function clearGeneratedSummary(noteId) {
    if (noteId) {
      delete generatedSummariesMap.value[noteId]
    } else {
      generatedSummariesMap.value = {}
    }
  }

  async function initializeNoteOverviews() {
    try {
      await db.open()
      //console.log('NoteOverviewDB opened successfully')
      await fetchNoteOverviews()
    } catch (error) {
      console.error('Failed to initialize NoteOverviewDB:', error)
    }
  }

  // New functions for summary operations
  async function addOrUpdateSummary(noteId, summary) {
    try {
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(existingOverview.id, { summary })
        console.log('Updated summary in database:', { noteId, summary })
      } else {
        const id = await db.noteOverviews.add({ noteId, summary })
        console.log('Added new summary to database:', { id, noteId, summary })
      }
      const index = noteOverviews.value.findIndex(no => no.noteId === noteId)
      if (index !== -1) {
        noteOverviews.value[index] = { ...noteOverviews.value[index], summary }
      } else {
        noteOverviews.value.push({ noteId, summary })
      }
    } catch (error) {
      console.error('Failed to add or update summary:', error)
      throw error
    }
  }

  async function getSummary(noteId) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      return overview ? overview.summary : ''
    } catch (error) {
      console.error('Failed to get summary:', error)
      throw error
    }
  }

  async function deleteSummary(noteId) {
    try {
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(existingOverview.id, { summary: '' })
        console.log('Deleted summary for noteId:', noteId)
      }
      const index = noteOverviews.value.findIndex(no => no.noteId === noteId)
      if (index !== -1) {
        noteOverviews.value[index] = { ...noteOverviews.value[index], summary: '' }
      }
    } catch (error) {
      console.error('Failed to delete summary:', error)
      throw error
    }
  }

  async function generateSummary(noteId, docContent) {
    try {
      // 设置最大输出字符数（约等于tokens的1/4）
      const MAX_SUMMARY_LENGTH = 100;

      const prompt = `请总结以下笔记内容。要求：
1. 输出不超过${MAX_SUMMARY_LENGTH}个字符
2. 突出核心要点
3. 使用简洁明了的语言
4. 如果输出超过限制将被截断

笔记内容：
${docContent}`

      const { response } = await aiStore.singleTurnConversation(prompt)
      
      // 如果超过最大长度，进行截断
      const trimmedResponse = response.length > MAX_SUMMARY_LENGTH * 4
        ? response.substring(0, MAX_SUMMARY_LENGTH * 4) + '...'
        : response;

      setGeneratedSummary(noteId, trimmedResponse)
      return trimmedResponse
    } catch (error) {
      console.error('Failed to generate summary:', error)
      throw error
    }
  }

  // 添加这个新函数
  async function ensureNoteOverviewExists(noteId) {
    const existingOverview = await db.noteOverviews.where({ noteId }).first()
    if (!existingOverview) {
      await addOrUpdateNoteOverview(noteId, '', [])
      console.log('Created new empty note overview for noteId:', noteId)
    }
  }

  // 添加 watch 函数
  watch(currentNoteId, async (newNoteId) => {
    if (newNoteId) {
      await ensureNoteOverviewExists(newNoteId)
    }
  })

  async function clearNoteOverviewStore() {
    try {
      // 清空数据库
      await db.noteOverviews.clear()
      
      // 重置所有响应式状态
      noteOverviews.value = []
      currentNoteId.value = null
      generatedFlashcardsMap.value = {}
      generatedSummariesMap.value = {}
      
      console.log('Successfully cleared all note overview data')
    } catch (error) {
      console.error('Failed to clear note overview data:', error)
      throw error
    }
  }

  return {
    noteOverviews,
    fetchNoteOverviews,
    addOrUpdateNoteOverview,
    getNoteOverview,
    deleteNoteOverview,
    currentNoteId,
    setCurrentNoteId,
    addFlashcard,
    removeFlashcard,
    updateFlashcard,
    setFlashcards,
    generateFlashcards,
    getGeneratedFlashcards,
    setGeneratedFlashcards,
    removeGeneratedFlashcard,
    clearGeneratedFlashcards,
    getGeneratedSummary,
    setGeneratedSummary,
    clearGeneratedSummary,
    initializeNoteOverviews,
    addOrUpdateSummary,
    getSummary,
    deleteSummary,
    generateSummary,
    ensureNoteOverviewExists,
    clearNoteOverviewStore,
  }
})
