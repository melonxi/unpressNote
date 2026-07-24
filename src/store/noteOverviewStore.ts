import { defineStore } from 'pinia'
import Dexie, { type Table } from 'dexie'
import { ref, watch } from 'vue'
import { useAIStore } from './aiChatStore'

export interface Flashcard {
  id: number
  question: string
  answer: string
}

export interface FlashcardInput {
  question: string
  answer: string
}

interface NoteOverviewRecord {
  id?: number
  noteId: string
  summary?: string
  keywords?: string[]
  flashcards?: Flashcard[]
}

interface NoteOverviewInput extends Omit<NoteOverviewRecord, 'id'> {}

interface NoteOverviewDatabase extends Dexie {
  noteOverviews: Table<NoteOverviewRecord, number, NoteOverviewInput>
}

type GeneratedFlashcardsMap = Record<string, Flashcard[]>
type GeneratedSummariesMap = Record<string, string>

function toErrorDetails(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return { message: error.message, stack: error.stack }
  }

  return { message: String(error) }
}

function getStoredOverviewId(overview: NoteOverviewRecord): number {
  if (overview.id === undefined) {
    throw new Error(`笔记概览缺少数据库 ID：${overview.noteId}`)
  }

  return overview.id
}

function parseGeneratedFlashcards(response: string): Flashcard[] {
  const cleanedResponse = response.replace(/```json\n|\n```/g, '').trim()
  const parsed: unknown = JSON.parse(cleanedResponse)

  if (!Array.isArray(parsed)) {
    throw new Error('生成的闪卡格式不正确')
  }

  return parsed.map((flashcard) => {
    if (
      !flashcard
      || typeof flashcard !== 'object'
      || typeof (flashcard as FlashcardInput).question !== 'string'
      || typeof (flashcard as FlashcardInput).answer !== 'string'
    ) {
      throw new Error('生成的闪卡格式不正确')
    }

    const { question, answer } = flashcard as FlashcardInput
    return { id: Date.now() + Math.random(), question, answer }
  })
}

const db = new Dexie('NoteOverviewDB') as NoteOverviewDatabase
db.version(2).stores({
  noteOverviews: '++id, noteId, summary, keywords, flashcards'
})

// Remove or comment out the event listeners if they're not needed
// db.on('ready', () => console.log('NoteOverviewDB is ready'))
// db.on('versionchange', () => console.log('NoteOverviewDB version changed'))
// db.on('populate', () => console.log('NoteOverviewDB is being populated'))

export const useNoteOverviewStore = defineStore('noteOverview', () => {
  const noteOverviews = ref<NoteOverviewRecord[]>([])
  const currentNoteId = ref<string | null>(null)
  const aiStore = useAIStore()
  const generatedFlashcardsMap = ref<GeneratedFlashcardsMap>({})
  const generatedSummariesMap = ref<GeneratedSummariesMap>({})

  async function fetchNoteOverviews(): Promise<void> {
    try {
      noteOverviews.value = await db.noteOverviews.toArray()
      //console.log('Retrieved note overviews:', noteOverviews.value)
    } catch (error) {
      console.error('Failed to fetch note overviews:', error)
      throw error
    }
  }

  async function addOrUpdateNoteOverview(
    noteId: string,
    summary: string,
    flashcards: Flashcard[] = [],
  ): Promise<void> {
    try {
      const serializableFlashcards = flashcards.map((flashcard) => ({
        id: flashcard.id,
        question: flashcard.question,
        answer: flashcard.answer
      }));
      const overviewData: NoteOverviewInput = { noteId, summary, flashcards: serializableFlashcards };
      
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(getStoredOverviewId(existingOverview), overviewData)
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
      const details = toErrorDetails(error)
      console.error('Error details:', details.message, details.stack)
      throw error
    }
  }

  async function getNoteOverview(noteId: string): Promise<NoteOverviewRecord | undefined> {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      return overview
    } catch (error) {
      console.error('Failed to get note overview:', error)
      throw error
    }
  }

  async function deleteNoteOverview(noteId: string): Promise<void> {
    try {
      await db.noteOverviews.where({ noteId }).delete()
      noteOverviews.value = noteOverviews.value.filter(no => no.noteId !== noteId)
      console.log('Deleted note overview:', noteId)
    } catch (error) {
      console.error('Failed to delete note overview:', error)
      throw error
    }
  }

  function setCurrentNoteId(noteId: string | null): void {
    currentNoteId.value = noteId
  }

  // Flashcards methods
  async function addFlashcard(noteId: string, flashcard: FlashcardInput): Promise<void> {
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

  async function removeFlashcard(noteId: string, flashcardId: number): Promise<void> {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const currentFlashcards = Array.isArray(overview.flashcards) ? overview.flashcards : []
        const updatedFlashcards = currentFlashcards.filter(flashcard => flashcard.id !== flashcardId)
        const overviewId = getStoredOverviewId(overview)
        await db.noteOverviews.update(overviewId, { flashcards: updatedFlashcards })
        const index = noteOverviews.value.findIndex(no => no.id === overviewId)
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

  async function updateFlashcard(
    noteId: string,
    flashcardId: number,
    updatedFlashcard: Partial<FlashcardInput>,
  ): Promise<void> {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const currentFlashcards = Array.isArray(overview.flashcards) ? overview.flashcards : []
        const updatedFlashcards = currentFlashcards.map(flashcard =>
          flashcard.id === flashcardId ? { ...flashcard, ...updatedFlashcard } : flashcard
        )
        const overviewId = getStoredOverviewId(overview)
        await db.noteOverviews.update(overviewId, { flashcards: updatedFlashcards })
        const index = noteOverviews.value.findIndex(no => no.id === overviewId)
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

  async function setFlashcards(noteId: string, flashcards: Flashcard[]): Promise<void> {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const overviewId = getStoredOverviewId(overview)
        await db.noteOverviews.update(overviewId, { flashcards })
        const index = noteOverviews.value.findIndex(no => no.id === overviewId)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, flashcards }
        }
        console.log('Updated flashcards for note:', noteId)
      } else {
        // 如果概览不存在，创建一个新的
        await addOrUpdateNoteOverview(noteId, '', flashcards)
      }
    } catch (error) {
      console.error('Failed to set flashcards:', error)
      throw error
    }
  }

  async function generateFlashcards(
    noteId: string,
    docContent: string,
    count = 3,
    existingFlashcards: Flashcard[] = [],
  ): Promise<Flashcard[]> {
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
      
      let newFlashcards: Flashcard[]
      try {
        newFlashcards = parseGeneratedFlashcards(response)
        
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

  function getGeneratedFlashcards(noteId: string | null | undefined): Flashcard[] {
    if (!noteId) return []
    return generatedFlashcardsMap.value[noteId] || []
  }

  function setGeneratedFlashcards(noteId: string, flashcards: Flashcard[]): void {
    generatedFlashcardsMap.value[noteId] = flashcards
  }

  function removeGeneratedFlashcard(noteId: string | null | undefined, flashcardId: number): void {
    if (!noteId) return
    if (generatedFlashcardsMap.value[noteId]) {
      generatedFlashcardsMap.value[noteId] = generatedFlashcardsMap.value[noteId].filter(f => f.id !== flashcardId)
    }
  }

  function clearGeneratedFlashcards(noteId?: string | null): void {
    if (noteId) {
      delete generatedFlashcardsMap.value[noteId]
    } else {
      generatedFlashcardsMap.value = {}
    }
  }

  function getGeneratedSummary(noteId: string | null | undefined): string {
    if (!noteId) return ''
    return generatedSummariesMap.value[noteId] || ''
  }

  function setGeneratedSummary(noteId: string, summary: string): void {
    generatedSummariesMap.value[noteId] = summary
  }

  function clearGeneratedSummary(noteId?: string | null): void {
    if (noteId) {
      delete generatedSummariesMap.value[noteId]
    } else {
      generatedSummariesMap.value = {}
    }
  }

  async function initializeNoteOverviews(): Promise<void> {
    try {
      await db.open()
      //console.log('NoteOverviewDB opened successfully')
      await fetchNoteOverviews()
    } catch (error) {
      console.error('Failed to initialize NoteOverviewDB:', error)
    }
  }

  // New functions for summary operations
  async function addOrUpdateSummary(noteId: string, summary: string): Promise<void> {
    try {
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(getStoredOverviewId(existingOverview), { summary })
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

  async function getSummary(noteId: string): Promise<string> {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      return overview?.summary ?? ''
    } catch (error) {
      console.error('Failed to get summary:', error)
      throw error
    }
  }

  async function deleteSummary(noteId: string): Promise<void> {
    try {
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(getStoredOverviewId(existingOverview), { summary: '' })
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

  async function generateSummary(noteId: string, docContent: string): Promise<string> {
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
  async function ensureNoteOverviewExists(noteId: string): Promise<void> {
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

  async function clearNoteOverviewStore(): Promise<void> {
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
