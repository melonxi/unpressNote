import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'

const db = new Dexie('NotesDB')
db.version(1).stores({
  notes: '++id, title, content, created_at, updated_at, parent_id',
})

const NOTE_TREE_KEY = 'note-tree-structure'

export const useNoteStore = defineStore('notes', () => {
  const noteTreeMap = ref({})
  const isInitialized = ref(false)
  const openNotes = ref([])
  const currentNoteId = ref(null)
  const selectedNotes = ref([])
  const isSelectionMode = ref(false)

  const rootNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.parent_id === 0)
  })

  watch(noteTreeMap, () => {
    saveNoteTreeToStorage()
  }, { deep: true })

  async function initializeNoteTree() {
    try {
      const treeStructure = localStorage.getItem(NOTE_TREE_KEY)
      if (treeStructure) {
        noteTreeMap.value = JSON.parse(treeStructure)
      } else {
        await loadNotesFromDB()
      }
    } catch (error) {
      console.log('Error loading note tree, loading from database...', error)
      await loadNotesFromDB()
    }
    isInitialized.value = true
  }

  async function loadNotesFromDB() {
    try {
      const notes = await db.notes.toArray()
      const treeMap = {}
      notes.forEach(note => {
        treeMap[note.id] = { ...note, children: [], content: typeof note.content === 'string' ? JSON.parse(note.content) : note.content }
      })
      noteTreeMap.value = treeMap
      buildTreeStructure()
      saveNoteTreeToStorage()
    } catch (error) {
      console.error('Failed to fetch notes:', error)
      ElMessage.error('Failed to load notes')
    }
  }

  function buildTreeStructure() {
    Object.values(noteTreeMap.value).forEach(note => {
      if (note.parent_id !== 0) {
        const parent = noteTreeMap.value[note.parent_id]
        if (parent) {
          parent.children.push(note)
        }
      }
    })
  }

  function saveNoteTreeToStorage() {
    try {
      const plainNoteTreeMap = JSON.parse(JSON.stringify(noteTreeMap.value))
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(plainNoteTreeMap))
      syncToDatabase(plainNoteTreeMap)
    } catch (error) {
      console.error('Failed to save note tree:', error)
      ElMessage.error('Failed to save note tree structure')
    }
  }

  async function syncToDatabase(plainNoteTreeMap) {
    try {
      const notes = Object.values(plainNoteTreeMap)
      await db.transaction('rw', db.notes, async () => {
        const existingIds = await db.notes.toCollection().primaryKeys()
        const existingIdSet = new Set(existingIds)

        for (const note of notes) {
          if (existingIdSet.has(note.id)) {
            await db.notes.update(note.id, note)
          } else {
            await db.notes.add(note)
          }
          existingIdSet.delete(note.id)
        }

        for (const idToDelete of existingIdSet) {
          await db.notes.delete(idToDelete)
        }
      })
      console.log('Notes synced to database successfully')
    } catch (error) {
      console.error('Failed to sync notes to database:', error)
      ElMessage.error('Failed to sync notes to database')
    }
  }

  async function addNote(note, parentId = 0) {
    try {
      console.log(`开始添加新笔记，父ID: ${parentId}`);
      const newNote = {
        ...note,
        content: typeof note.content === 'string' ? note.content : JSON.stringify(note.content),
        parent_id: parentId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      const id = Date.now();
      newNote.id = id;
      newNote.children = [];
      console.log(`生成新笔记，ID: ${id}`);
      noteTreeMap.value[id] = newNote;
      if (parentId !== 0) {
        console.log(`将新笔记添加到父笔记的 children 数组，父ID: ${parentId}, 子ID: ${id}`);
        noteTreeMap.value[parentId].children.push(newNote);
      }
      console.log(`新笔记添加完成，ID: ${id}`);
      openNote(newNote); // 确保新笔记被打开
      return newNote;
    } catch (error) {
      console.error('添加笔记失败:', error);
      ElMessage.error('添加笔记失败');
    }
  }

  async function updateNote(updatedNote) {
    try {
      console.log(`开始更新笔记，ID: ${updatedNote.id}`);
      
      if (noteTreeMap.value[updatedNote.id]) {
        noteTreeMap.value[updatedNote.id] = {
          ...noteTreeMap.value[updatedNote.id],
          ...updatedNote,
          children: noteTreeMap.value[updatedNote.id].children
        };

        // 更新 openNotes
        const openNoteIndex = openNotes.value.findIndex(n => n.id === updatedNote.id);
        if (openNoteIndex !== -1) {
          openNotes.value[openNoteIndex] = {
            ...openNotes.value[openNoteIndex],
            ...updatedNote
          };
          // 触发响应式更新
          openNotes.value = [...openNotes.value];
        }

        if (updatedNote.parent_id !== 0) {
          const parentNote = noteTreeMap.value[updatedNote.parent_id];
          if (parentNote) {
            const childIndex = parentNote.children.findIndex(child => child.id === updatedNote.id);
            if (childIndex !== -1) {
              parentNote.children[childIndex] = {
                ...parentNote.children[childIndex],
                ...updatedNote
              };
            }
          }
        }

        console.log(`笔记更新完成，ID: ${updatedNote.id}`);
      } else {
        console.log(`未找到要更新的笔记，ID: ${updatedNote.id}`);
      }

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToStorage();
    } catch (error) {
      console.error('更新笔记失败:', error);
      ElMessage.error('更新笔记失败');
    }
  }

  async function updateNoteInEditor(noteId, field, updatedData) {
    try {
      console.log(`开始更新笔记${field}，ID: ${noteId}`);
      const note = noteTreeMap.value[noteId];
      if (note) {
        const updatedNote = {
          ...note,
          [field]: field === 'content' ? JSON.stringify(updatedData) : updatedData.trim(),
          updated_at: new Date().toISOString()
        };

        // 更新 noteTreeMap
        noteTreeMap.value[noteId] = updatedNote;

        // 更新 openNotes
        const openNoteIndex = openNotes.value.findIndex(n => n.id === noteId);
        if (openNoteIndex !== -1) {
          openNotes.value[openNoteIndex] = updatedNote;
          // 触发响应式更新
          openNotes.value = [...openNotes.value];
        }

        // 如果是更新标题，还需要更新父笔记的 children
        if (field === 'title' && updatedNote.parent_id !== 0) {
          const parentNote = noteTreeMap.value[updatedNote.parent_id];
          if (parentNote) {
            const childIndex = parentNote.children.findIndex(child => child.id === noteId);
            if (childIndex !== -1) {
              parentNote.children[childIndex] = updatedNote;
            }
          }
        }

        noteTreeMap.value = { ...noteTreeMap.value };
        saveNoteTreeToStorage();
        console.log(`笔记${field}更新完成，ID: ${noteId}`);
      } else {
        console.log(`未找到要更新的笔记，ID: ${noteId}`);
      }
    } catch (error) {
      console.error(`更新笔记${field}失败:`, error);
      ElMessage.error(`更新笔记${field}失败`);
    }
  }

  async function deleteNote(noteId, deleteChildren = true) {
    try {
      console.log(`开始删除笔记，ID: ${noteId}, 删除子笔记: ${deleteChildren}`);
      const noteToDelete = noteTreeMap.value[noteId];
      if (!noteToDelete) {
        console.log(`未找到要删除的笔记，ID: ${noteId}`);
        return;
      }

      if (deleteChildren) {
        console.log(`删除笔记及其所有子笔记，ID: ${noteId}`);
        await deleteNoteAndChildren(noteId);
      } else {
        console.log(`仅删除当前笔记，保留子笔记，ID: ${noteId}`);
        await deleteNoteAndKeepChildren(noteId);
      }

      console.log(`强制更新 noteTreeMap 以触发 UI 更新`);
      noteTreeMap.value = { ...noteTreeMap.value };
      
      await new Promise(resolve => setTimeout(resolve, 0));
      
      console.log(`调用 saveNoteTreeToStorage 以确保与本地存储同步`);
      saveNoteTreeToStorage();

      console.log(`关闭已删除的笔记标签，ID: ${noteId}`);
      closeNote(noteId);

      console.log(`笔记删除操作完成，ID: ${noteId}`);
    } catch (error) {
      console.error(`删除笔记失败，ID: ${noteId}，错误:`, error);
      ElMessage.error('删除笔记失败');
    }
  }

  async function deleteNoteAndChildren(noteId) {
    const noteToDelete = noteTreeMap.value[noteId];
    if (!noteToDelete) {
      console.log(`未找到要删除的笔记，ID: ${noteId}`);
      return;
    }

    console.log(`开始递归删除笔记及其子笔记，ID: ${noteId}`);
    for (const childNote of noteToDelete.children) {
      await deleteNoteAndChildren(childNote.id);
    }

    console.log(`从 noteTreeMap 中删除笔记，ID: ${noteId}`);
    delete noteTreeMap.value[noteId];

    closeNote(noteId);

    if (noteToDelete.parent_id !== 0) {
      const parentNote = noteTreeMap.value[noteToDelete.parent_id];
      if (parentNote) {
        console.log(`从父笔记的 children 数组中移除笔记，父ID: ${noteToDelete.parent_id}, 子ID: ${noteId}`);
        parentNote.children = parentNote.children.filter(child => child.id !== noteId);
      }
    }
  }

  async function deleteNoteAndKeepChildren(noteId) {
    const noteToDelete = noteTreeMap.value[noteId];
    if (!noteToDelete) {
      console.log(`未找到要删除的笔记，ID: ${noteId}`);
      return;
    }

    console.log(`开始删除笔记并保留子笔记，ID: ${noteId}`);
    for (const childNote of noteToDelete.children) {
      console.log(`更新子笔记的父ID，子ID: ${childNote.id}, 新父ID: ${noteToDelete.parent_id}`);
      childNote.parent_id = noteToDelete.parent_id;
      noteTreeMap.value[childNote.id] = {
        ...noteTreeMap.value[childNote.id],
        parent_id: childNote.parent_id
      };

      if (noteToDelete.parent_id !== 0) {
        const parentNote = noteTreeMap.value[noteToDelete.parent_id];
        if (parentNote) {
          console.log(`将子笔记添加到新父笔记的 children 数组，父ID: ${noteToDelete.parent_id}, 子ID: ${childNote.id}`);
          parentNote.children.push(childNote);
        }
      } else {
        console.log(`将子笔记设置为根笔记，ID: ${childNote.id}`);
        noteTreeMap.value[childNote.id].parent_id = 0;
      }
    }

    console.log(`从 noteTreeMap 中删除笔记，ID: ${noteId}`);
    delete noteTreeMap.value[noteId];

    if (noteToDelete.parent_id !== 0) {
      const parentNote = noteTreeMap.value[noteToDelete.parent_id];
      if (parentNote) {
        console.log(`从原父笔记的 children 数组中移除当前笔记，父ID: ${noteToDelete.parent_id}, 子ID: ${noteId}`);
        parentNote.children = parentNote.children.filter(child => child.id !== noteId);
      }
    }
  }

  function openNote(note) {
    console.log('Opening note:', note);
    if (note && note.id && !openNotes.value.some(n => n.id === note.id)) {
      openNotes.value.push({ ...note })
      setCurrentNote(note.id.toString())
    }
  }

  function closeNote(noteId) {
    openNotes.value = openNotes.value.filter(n => n.id !== noteId)
    if (currentNoteId.value === noteId.toString()) {
      const nextNote = openNotes.value[0]
      setCurrentNote(nextNote ? nextNote.id.toString() : null)
    }
  }

  function setCurrentNote(id) {
    console.log('Setting current note:', id);
    currentNoteId.value = id ? id.toString() : null
  }

  async function clearAllNotes() {
    try {
      await db.notes.clear()
      noteTreeMap.value = {}
      openNotes.value = []
      currentNoteId.value = null
      localStorage.removeItem(NOTE_TREE_KEY)
      ElMessage.success('所有笔记已清空')
    } catch (error) {
      console.error('Failed to clear all notes:', error)
      ElMessage.error('清空笔记失败')
    }
  }

  function setSelectedNotes(noteIds) {
    selectedNotes.value = noteIds
  }

  async function batchDeleteNotes(noteIds) {
    for (const noteId of noteIds) {
      await deleteNote(noteId)
    }
    selectedNotes.value = []
  }

  function toggleSelectionMode() {
    isSelectionMode.value = !isSelectionMode.value
    if (!isSelectionMode.value) {
      selectedNotes.value = []
    }
  }

  async function createNewNote() {
    try {
      const newNote = {
        title: 'New Note',
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Start writing here...'
                }
              ]
            }
          ]
        },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        parent_id: 0,
      }
      const createdNote = await addNote(newNote)
      openNote(createdNote)
      setCurrentNote(createdNote.id.toString())
      return createdNote
    } catch (error) {
      console.error('Failed to create new note:', error)
      ElMessage.error('创建新笔记失败')
      throw error
    }
  }

  async function closeAllNotes() {
    openNotes.value = []
    currentNoteId.value = null
  }

  return {
    noteTreeMap,
    rootNotes,
    isInitialized,
    initializeNoteTree,
    addNote,
    updateNote,
    updateNoteInEditor,
    deleteNote,
    openNotes,
    currentNoteId,
    openNote,
    closeNote,
    setCurrentNote,
    clearAllNotes,
    selectedNotes,
    setSelectedNotes,
    batchDeleteNotes,
    isSelectionMode,
    toggleSelectionMode,
    createNewNote,
    closeAllNotes,
  }
})