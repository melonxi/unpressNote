import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref } from 'vue'
import { useAIStore } from './aiChatStore'

const db = new Dexie('NoteOverviewDB')
db.version(2).stores({
  noteOverviews: '++id, noteId, summary, keywords, flashcards'
})

export const useNoteOverviewStore = defineStore('noteOverview', () => {
  const noteOverviews = ref([])
  const currentNoteId = ref(null)
  const aiStore = useAIStore()

  async function fetchNoteOverviews() {
    try {
      noteOverviews.value = await db.noteOverviews.toArray()
      console.log('Retrieved note overviews:', noteOverviews.value)
    } catch (error) {
      console.error('Failed to fetch note overviews:', error)
      throw error
    }
  }

  async function addOrUpdateNoteOverview(noteId, summary, keywords = [], flashcards = []) {
    try {
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(existingOverview.id, { summary, keywords, flashcards })
        const index = noteOverviews.value.findIndex(no => no.id === existingOverview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...existingOverview, summary, keywords, flashcards }
        }
        console.log('Updated note overview:', { noteId, summary, keywords, flashcards })
      } else {
        const id = await db.noteOverviews.add({ noteId, summary, keywords, flashcards })
        const newOverview = { id, noteId, summary, keywords, flashcards }
        noteOverviews.value.push(newOverview)
        console.log('Added note overview:', newOverview)
      }
    } catch (error) {
      console.error('Failed to add or update note overview:', error)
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

  // Keywords methods
  async function addKeyword(noteId, keyword) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const updatedKeywords = [...new Set([...overview.keywords, keyword])]
        await db.noteOverviews.update(overview.id, { keywords: updatedKeywords })
        const index = noteOverviews.value.findIndex(no => no.id === overview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, keywords: updatedKeywords }
        }
        console.log('Added keyword:', keyword, 'to note:', noteId)
      }
    } catch (error) {
      console.error('Failed to add keyword:', error)
      throw error
    }
  }

  async function removeKeyword(noteId, keyword) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const updatedKeywords = overview.keywords.filter(k => k !== keyword)
        await db.noteOverviews.update(overview.id, { keywords: updatedKeywords })
        const index = noteOverviews.value.findIndex(no => no.id === overview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, keywords: updatedKeywords }
        }
        console.log('Removed keyword:', keyword, 'from note:', noteId)
      }
    } catch (error) {
      console.error('Failed to remove keyword:', error)
      throw error
    }
  }

  async function updateKeywords(noteId, keywords) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        await db.noteOverviews.update(overview.id, { keywords })
        const index = noteOverviews.value.findIndex(no => no.id === overview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, keywords }
        }
        console.log('Updated keywords for note:', noteId)
      }
    } catch (error) {
      console.error('Failed to update keywords:', error)
      throw error
    }
  }

  // Flashcards methods
  async function addFlashcard(noteId, flashcard) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      if (overview) {
        const newFlashcard = { ...flashcard, id: Date.now() }
        const updatedFlashcards = [...overview.flashcards, newFlashcard]
        await db.noteOverviews.update(overview.id, { flashcards: updatedFlashcards })
        const index = noteOverviews.value.findIndex(no => no.id === overview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...overview, flashcards: updatedFlashcards }
        }
        console.log('Added flashcard to note:', noteId)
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

  async function generateFlashcards(noteId, summary, count = 3) {
    try {
      const prompt = `根据以下笔记概述生成 ${count} 张闪卡。每张闪卡应包含一个问题和相应的答案。请以JSON格式返回结果，格式为：[{"question": "问题1", "answer": "答案1"}, {"question": "问题2", "answer": "答案2"}, ...]

笔记概述：
${summary}`

      const { response } = await aiStore.singleTurnConversation(prompt)
      
      let flashcards
      try {
        // 移除可能存在的Markdown格式标记
        const cleanedResponse = response.replace(/```json\n|\n```/g, '').trim()
        flashcards = JSON.parse(cleanedResponse)
      } catch (error) {
        console.error('解析AI响应失败:', error)
        throw new Error('生成的闪卡格式不正确')
      }

      if (!Array.isArray(flashcards) || flashcards.length === 0) {
        throw new Error('未能生成有效的闪卡')
      }

      return flashcards.map(fc => ({ ...fc, id: Date.now() + Math.random() }))
    } catch (error) {
      console.error('生成闪卡失败:', error)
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
    addKeyword,
    removeKeyword,
    updateKeywords,
    addFlashcard,
    removeFlashcard,
    updateFlashcard,
    setFlashcards,
    generateFlashcards,
  }
})
