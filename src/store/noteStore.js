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
  const activeTab = ref(null)

  const rootNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.parent_id === 0)
  })

  // 监听 noteTreeMap 的变化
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
        treeMap[note.id] = { ...note, children: [] }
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
        await db.notes.clear()
        await db.notes.bulkAdd(notes)
      })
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
      return newNote;
    } catch (error) {
      console.error('添加笔记失败:', error);
      ElMessage.error('添加笔记失败');
    }
  }

  async function updateNote(updatedNote) {
    try {
      console.log(`开始更新笔记，ID: ${updatedNote.id}`);
      noteTreeMap.value[updatedNote.id] = { 
        ...updatedNote, 
        children: noteTreeMap.value[updatedNote.id].children 
      };
      console.log(`笔记更新完成，ID: ${updatedNote.id}`);
    } catch (error) {
      console.error('更新笔记失败:', error);
      ElMessage.error('更新笔记失败');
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
      
      // 添加一个小延迟，确保状态更新后再触发 UI 更新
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
    if (note && note.id && !openNotes.value.some(n => n.id === note.id)) {
      openNotes.value.push(note)
      setActiveTab(note.id.toString())
    }
  }

  function closeNote(noteId) {
    openNotes.value = openNotes.value.filter(n => n.id !== noteId)
    if (activeTab.value === noteId.toString()) {
      const nextNote = openNotes.value[0]
      setActiveTab(nextNote ? nextNote.id.toString() : null)
    }
  }

  function setActiveTab(tabId) {
    activeTab.value = tabId
    // 如果没有打开的笔记，确保 activeTab 为 null
    if (openNotes.value.length === 0) {
      activeTab.value = null
    }
  }

  async function clearAllNotes() {
    try {
      // 清空数据库
      await db.notes.clear()

      // 清空内存中的数据
      noteTreeMap.value = {}
      openNotes.value = []
      activeTab.value = null

      // 清空本地存储
      localStorage.removeItem(NOTE_TREE_KEY)

      ElMessage.success('所有笔记已清空')
    } catch (error) {
      console.error('Failed to clear all notes:', error)
      ElMessage.error('清空笔记失败')
    }
  }

  return {
    noteTreeMap,
    rootNotes,
    isInitialized,
    initializeNoteTree,
    addNote,
    updateNote,
    deleteNote,
    openNotes,
    activeTab,
    openNote,
    closeNote,
    setActiveTab,
    clearAllNotes,
  }
})
