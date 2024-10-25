import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useNoteOverviewStore } from './noteOverviewStore'
import { useDocChatStore } from './docChatStore'
import { useRagStore } from './ragStore'
import { v4 as uuidv4 } from 'uuid'  // 添加这行导入

const db = new Dexie('NotesDB')
db.version(2).stores({
  notes: '++id, title, content, created_at, updated_at, parent_id, is_trash, is_in_knowledge_base, is_favorite',
})

const NOTE_TREE_KEY = 'note-tree-structure'
const NOTE_CONTENTS_KEY = 'note-contents'  // 新增：笔记内容的键

export const useNoteStore = defineStore('notes', () => {
  const ragStore = useRagStore()
  const noteTreeMap = ref({})
  const noteContents = ref({})  // 新增：用于存储笔记内容
  const isInitialized = ref(false)
  const openNotes = ref([])
  const currentNoteId = ref(null)
  const selectedNotes = ref([])
  const isSelectionMode = ref(false)
  const cursorPositions = ref({})
  const currentNote = computed(() => {
    if (!currentNoteId.value) return null
    return noteTreeMap.value[currentNoteId.value] || null
  })

  const rootNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.parent_id === 0)
  })

  // Add a new computed property for trash notes
  const trashNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.is_trash)
  })

  const favoriteNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.is_favorite && !note.is_trash)
  })

  const allFavoriteNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.is_favorite)
  })

  const treeData = computed(() => {
    const allNotes = Object.values(noteTreeMap.value)
    const rootNotes = allNotes.filter(note => note.parent_id === '0' && !note.is_trash)

    function addChildrenRecursively(note) {
      const children = allNotes.filter(n => n.parent_id === note.id && !n.is_trash)
      const { id, title, parent_id, is_favorite, is_trash } = note
      const noteWithoutContent = { id, title, parent_id, is_favorite, is_trash }
      if (children.length > 0) {
        noteWithoutContent.children = children.map(addChildrenRecursively)
      }
      return noteWithoutContent
    }

    return rootNotes.map(addChildrenRecursively)
  })

  watch(noteTreeMap, () => {
    saveNoteTreeToStorage()
  }, { deep: true })

  async function initializeNoteTree() {
    try {
      const treeStructure = localStorage.getItem(NOTE_TREE_KEY)
      const contentsStructure = localStorage.getItem(NOTE_CONTENTS_KEY)  // 新增：获取笔记内容
      if (treeStructure && contentsStructure) {
        noteTreeMap.value = JSON.parse(treeStructure)
        noteContents.value = JSON.parse(contentsStructure)  // 新增：解析笔记内容
      } else {
        await loadNotesFromDB()
      }
    } catch (error) {
      console.error('Error loading note tree, loading from database...', error)
      await loadNotesFromDB()
    }
    isInitialized.value = true
    if (rootNotes.value.length > 0) {
      currentNoteId.value = rootNotes.value[0].id 
    } else {
      currentNoteId.value = null
    }
  }

  async function loadNotesFromDB() {
    try {
      const notes = await db.notes.toArray()
      const treeMap = {}
      const contents = {}
      notes.forEach(note => {
        const { content, ...noteWithoutContent } = note
        treeMap[note.id] = { 
          ...noteWithoutContent, 
          children: [],
          is_trash: note.is_trash || false,
          is_in_knowledge_base: note.is_in_knowledge_base || false,
          is_favorite: note.is_favorite || false
        }
        contents[note.id] = typeof content === 'string' ? JSON.parse(content) : content
      })
      noteTreeMap.value = treeMap
      noteContents.value = contents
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
  //实时更新笔记：将内存数据noteTreeMap完整同步到本地的localStorage
  function saveNoteTreeToStorage() {
    try {
      const plainNoteTreeMap = JSON.parse(JSON.stringify(noteTreeMap.value))
      const plainNoteContents = JSON.parse(JSON.stringify(noteContents.value))
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(plainNoteTreeMap))
      localStorage.setItem(NOTE_CONTENTS_KEY, JSON.stringify(plainNoteContents))
      syncToDatabase(plainNoteTreeMap, plainNoteContents)
    } catch (error) {
      console.error('Failed to save note tree and contents:', error)
      ElMessage.error('Failed to save notes')
    }
  }
  //实时更新笔记：将内存数据noteTreeMap完整同步到本地的dexie数据库
  async function syncToDatabase(plainNoteTreeMap, contents) {
    try {
      const notes = Object.values(plainNoteTreeMap).map(note => ({
        id: note.id,
        title: note.title,
        content: JSON.stringify(contents[note.id] || null),
        created_at: note.created_at,
        updated_at: note.updated_at,
        parent_id: note.parent_id,
        is_trash: note.is_trash || false,
        is_in_knowledge_base: note.is_in_knowledge_base || false,
        is_favorite: note.is_favorite || false
      }))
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
    } catch (error) {
      console.error('Failed to sync notes to database:', error)
      ElMessage.error('Failed to sync notes to database')
    }
  }

  // 实时更新笔记：将内存数据noteTreeMap中某一个笔记的局部更新同步到本地的localStorage
function updateNoteToLocalStorage(noteId, field, updatedData) {
  try {
    const storedTreeMap = JSON.parse(localStorage.getItem(NOTE_TREE_KEY) || '{}')
    const storedContents = JSON.parse(localStorage.getItem(NOTE_CONTENTS_KEY) || '{}')

    if (field === 'content') {
      storedContents[noteId] = updatedData
      localStorage.setItem(NOTE_CONTENTS_KEY, JSON.stringify(storedContents))
    } else {
      if (storedTreeMap[noteId]) {
        storedTreeMap[noteId][field] = updatedData
        storedTreeMap[noteId].updated_at = new Date().toISOString()
        localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(storedTreeMap))
      }
    }
  } catch (error) {
    console.error('Failed to update note in local storage:', error)
    ElMessage.error('Failed to save note to local storage')
  }
}

// 实时更新笔记：将内存数据noteTreeMap中某一个笔记的局部更新同步到本地的dexie数据库
async function updateNoteToDatabase(noteId, field, updatedData) {
  try {
    const note = await db.notes.get(noteId)
    if (note) {
      if (field === 'content') {
        note.content = JSON.stringify(updatedData)
      } else {
        note[field] = updatedData
      }
      note.updated_at = new Date().toISOString()
      await db.notes.update(noteId, note)
    }
  } catch (error) {
    console.error('Failed to update note in database:', error)
    ElMessage.error('Failed to save note to database')
  }
}

// 实时增量更新笔记系统
// 首先更新内存数据noteTreeMap，然后更新本地存储，最后更新数据库
// 注意：增量更新不会更新noteTreeMap的children，只会更新noteTreeMap本身
async function updateNoteInEditor(noteId, field, updatedData) {
  const note = noteTreeMap.value[noteId]
  if (note) {
    if (field === 'content') {
      noteContents.value[noteId] = updatedData
    } else {
      const oldValue = note[field]
      note[field] = updatedData.trim()
      note.updated_at = new Date().toISOString()
      
      if (field === 'title' && oldValue !== updatedData.trim()) {
        noteTreeMap.value = { ...noteTreeMap.value }
      }
    }
    
    // 使用新的增量更新函数
    updateNoteToLocalStorage(noteId, field, updatedData)
    await updateNoteToDatabase(noteId, field, updatedData)
  }
}

  //实时更新完整笔记到内存和本地存储以及数据库
async function updateNoteInEditorToAll(noteId, field, updatedData) {
  const note = noteTreeMap.value[noteId]
  if (note) {
    if (field === 'content') {
      noteContents.value[noteId] = updatedData
    } else {
      const oldValue = note[field]
      note[field] = updatedData.trim()
      note.updated_at = new Date().toISOString()
      
      // 只有在标题真正改变时才更新 noteTreeMap
      if (field === 'title' && oldValue !== updatedData.trim()) {
        noteTreeMap.value = { ...noteTreeMap.value }
      }
    }
    saveNoteTreeToStorage()
  }
}



  async function addNote(note) {
    try {
      const id = note.id || uuidv4();  // 使用 UUID 替代 Date.now().toString()
      noteTreeMap.value[id] = { 
        ...note, 
        id, 
        is_trash: false,
        is_in_knowledge_base: false,
        is_favorite:  false  // 确保设置默认值
      };
      if (note.parent_id !== '0') {
        const parentNote = noteTreeMap.value[note.parent_id];
        if (parentNote) {
          parentNote.children = parentNote.children || [];
          parentNote.children.push(noteTreeMap.value[id]);
        } else {
          console.warn(`父笔记 ${note.parent_id} 不存在`);
        }
      }
      return noteTreeMap.value[id];
    } catch (error) {
      console.error('添加笔记失败:', error);
      ElMessage.error('添加笔记失败');
      throw error;
    }
  }

  function createEmptyContent() {
    return {
      type: 'doc',
      content: []
    }
  }

  async function createNote(parentId = null, title = 'New Note') {
    const newNote = {
      id: uuidv4(),  // 使用 uuid 生成唯一 ID
      title: title,
      parent_id: parentId,
      children: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    console.log(newNote)
    const addedNote = await addNote(newNote)
    noteTreeMap.value[addedNote.id] = addedNote
    noteContents.value[addedNote.id] = createEmptyContent()
    saveNoteTreeToStorage()
    return newNote.id
  }

  async function createSubNote(parentId = '0', title = 'New Note') {
    //console.log('创建笔记, 父ID:', parentId, '标题:', title);
    try {
      const newNote = {
        id: uuidv4(),  // 使用 UUID
        title: title,
        content: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        parent_id: parentId,
        children: []
      };
      //console.log('createNote 创建的新笔记:', newNote);
      const createdNote = await addNote(newNote);

      //openNote(createdNote);
      //setCurrentNote(createdNote.id);
      return createdNote;
    } catch (error) {
      console.error('创建新笔记失败:', error);
      ElMessage.error('建笔记失败');
      throw error;
    }
  }

  function openNote(note) {
    //console.log('Opening note:', note);
    if (note && note.id && !openNotes.value.some(n => n.id === note.id)) {
      openNotes.value.push({ ...note })
      setCurrentNote(note.id)
    }
  }

  //打开笔记从id
  async function openNoteById(noteId) {
    const note = noteTreeMap.value[noteId]
    if (note) {
      openNote(note)
    }
  }

  async function updateNote(updatedNote) {
    try {
      if (noteTreeMap.value[updatedNote.id]) {
        noteTreeMap.value[updatedNote.id] = {
          ...noteTreeMap.value[updatedNote.id],
          ...updatedNote,
          children: noteTreeMap.value[updatedNote.id].children,
          is_in_knowledge_base: updatedNote.is_in_knowledge_base !== undefined 
            ? updatedNote.is_in_knowledge_base 
            : noteTreeMap.value[updatedNote.id].is_in_knowledge_base,
          is_favorite: updatedNote.is_favorite !== undefined
            ? updatedNote.is_favorite
            : noteTreeMap.value[updatedNote.id].is_favorite
        };

        // 触发响应式更新
        noteTreeMap.value = { ...noteTreeMap.value };
      }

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

      if (updatedNote.parent_id !== '0') {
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

      //console.log(`笔记更新完成，ID: ${updatedNote.id}`);
    } catch (error) {
      console.error('更新笔记失败:', error);
      ElMessage.error('更新笔记失败');
    }
  }

  const noteOverviewStore = useNoteOverviewStore()
  const docChatStore = useDocChatStore()

  async function deleteNote(noteId, deleteChildren = true) {
    try {
      //console.log(`开始删笔记，ID: ${noteId}, 删除子笔记: ${deleteChildren}`);
      const noteToDelete = noteTreeMap.value[noteId];
      if (!noteToDelete) {
        //console.log(`未找到要删除的笔记，ID: ${noteId}`);
        return;
      }

      if (noteToDelete.is_trash) {
        // Permanently delete the note
        delete noteTreeMap.value[noteId];

        // Delete associated noteOverview
        await noteOverviewStore.deleteNoteOverview(noteId)

        // Delete associated chatNoteAssociations
        await docChatStore.deleteAssociationsForNote(noteId)

        // Delete from RAG vector store
        await window.electronAPI.removeDocumentsFromVectorStore(noteId)

        // Delete from noteVector store
        await window.electronAPI.removeNoteFromVectorStore(noteId)
      } else {
        // Move to trash instead of deleting
        await moveNoteToTrash(noteId);
        return;
      }

      //console.log(`强制更新 noteTreeMap 以触发 UI 更新`);
      noteTreeMap.value = { ...noteTreeMap.value };
      
      await new Promise(resolve => setTimeout(resolve, 0));
      
      //console.log(`调用 saveNoteTreeToStorage 以确保与本地存储同步`);
      saveNoteTreeToStorage();

      //console.log(`闭已删除的笔记标签，ID: ${noteId}`);
      closeNote(noteId);

      //console.log(`笔记删除操作完成，ID: ${noteId}`);
    } catch (error) {
      console.error(`删除笔记失败，ID: ${noteId}，错误:`, error);
      ElMessage.error('删除笔记失败');
    }
  }

  async function deleteNoteAndChildren(noteId) {
    const noteToDelete = noteTreeMap.value[noteId];
    if (!noteToDelete) {
      //console.log(`未找到要删除的笔记，ID: ${noteId}`);
      return;
    }

    //console.log(`开始递归删除笔记及其子笔记，ID: ${noteId}`);
    for (const childNote of noteToDelete.children) {
      await deleteNoteAndChildren(childNote.id);
    }
    delete noteTreeMap.value[noteId];

    closeNote(noteId);

    if (noteToDelete.parent_id !== 0) {
      const parentNote = noteTreeMap.value[noteToDelete.parent_id];
      if (parentNote) {
        parentNote.children = parentNote.children.filter(child => child.id !== noteId);
      }
    }
  }

  async function deleteNoteAndKeepChildren(noteId) {
    const noteToDelete = noteTreeMap.value[noteId];
    if (!noteToDelete) {
      //console.log(`未找到要删除的笔记，ID: ${noteId}`);
      return;
    }

    //console.log(`开始删除笔记并保留子笔记，ID: ${noteId}`);
    for (const childNote of noteToDelete.children) {
      //console.log(`更新子笔记的父ID，子ID: ${childNote.id}, 新父ID: ${noteToDelete.parent_id}`);
      childNote.parent_id = noteToDelete.parent_id;
      noteTreeMap.value[childNote.id] = {
        ...noteTreeMap.value[childNote.id],
        parent_id: childNote.parent_id
      };

      if (noteToDelete.parent_id !== '0') {
        const parentNote = noteTreeMap.value[noteToDelete.parent_id];
        if (parentNote) {
          //console.log(`将子笔记添加到新父笔记的 children 数组，父ID: ${noteToDelete.parent_id}, 子ID: ${childNote.id}`);
          parentNote.children.push(childNote);
        }
      } else {
        //console.log(`将子笔记设置为根笔记，ID: ${childNote.id}`);
        noteTreeMap.value[childNote.id].parent_id = '0';
      }
    }

    //console.log(`从 noteTreeMap 中删除笔记，ID: ${noteId}`);
    delete noteTreeMap.value[noteId];

    if (noteToDelete.parent_id !== '0') {
      const parentNote = noteTreeMap.value[noteToDelete.parent_id];
      if (parentNote) {
        //console.log(`从原父笔记的 children 数组中移除当前笔记，ID: ${noteToDelete.parent_id}, 子ID: ${noteId}`);
        parentNote.children = parentNote.children.filter(child => child.id !== noteId);
      }
    }
  }

  function closeNote(noteId) {
    //console.log("关闭笔记:",noteId)
    openNotes.value = openNotes.value.filter(n => n.id !== noteId)
    //console.log("关闭笔记后:",openNotes.value)
    if (currentNoteId.value === noteId) {
      
      const nextNote = openNotes.value[0]
      removeCursorPosition(noteId)
      setCurrentNote(nextNote ? nextNote.id : null)
    }
  }

  function setCurrentNote(id) {
    //console.log('Setting current note:', id);
    currentNoteId.value = id
  }

  async function clearAllNotes() {
    try {
      await db.notes.clear()
      noteTreeMap.value = {}
      openNotes.value = []
      currentNoteId.value = null
      localStorage.removeItem(NOTE_TREE_KEY)
      ElMessage.success('所有笔记已彻底删除')
    } catch (error) {
      console.error('Failed to clear all notes:', error)
      ElMessage.error('清空笔记失')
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
    return createNote()
  }

  async function closeAllNotes() {
    openNotes.value = []
    currentNoteId.value = null
  }

  // Add a new function to move a note to trash
  async function moveNoteToTrash(noteId) {
    try {
      const noteToTrash = noteTreeMap.value[noteId];
      if (!noteToTrash) {
        return;
      }

      // Move children to the parent
      if (noteToTrash.parent_id !== '0') {
        const parentNote = noteTreeMap.value[noteToTrash.parent_id];
        if (parentNote) {
          parentNote.children = [
            ...parentNote.children.filter(child => child.id !== noteId),
            ...noteToTrash.children
          ];
        }
      }

      // Update children's parent_id
      noteToTrash.children.forEach(child => {
        noteTreeMap.value[child.id].parent_id = noteToTrash.parent_id;
      });

      // Update the note
      noteToTrash.is_trash = true;
      noteToTrash.parent_id = '0';
      noteToTrash.children = [];
      // 可以考虑给用户一个选择，或者保持收藏状态
      // noteToTrash.is_favorite = false; // 移入垃圾箱时取消收藏

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToStorage();
      closeNote(noteId);

      ElMessage.success('笔记已移动到垃圾箱');
    } catch (error) {
      console.error('移动笔记到垃圾箱失败:', error);
      ElMessage.error('移动笔记到垃圾箱失败');
    }
  }

  async function moveNoteToTrashAndChildren(noteId) {
    try {
      const noteToTrash = noteTreeMap.value[noteId];
      if (!noteToTrash) {
        //console.log(`未找到要移动到垃圾箱的笔记，ID: ${noteId}`);
        return;
      }

      // 递归函数来处理笔记及其子笔记
      const moveToTrashRecursive = (note) => {
        // 将笔记标记为垃圾
        closeNote(note.id);  // 关闭当前笔记
        note.is_trash = true; // 标记为垃圾
        note.is_favorite = false; // 取消收藏状态
        note.parent_id = '0'; // 将笔记移动到根级别
        
        //console.log('递归移动笔记到垃圾箱:', note.id,"已经标记为垃圾","子笔记列表:",note.children)

        // 处理笔记
        for (const child of note.children) {
          //console.log("当前处理的子笔记ID:",child.id)
          const childNote = noteTreeMap.value[child.id];
          if (childNote) {
            moveToTrashRecursive(childNote);
          }
        }
        // 清空当前笔记的子笔记列表
        note.children = []
        //console.log("清空子笔记列表后:",note.children)
        
      };

      // 从父笔记中移除当前笔记
      if (noteToTrash.parent_id !== '0') {
        const parentNote = noteTreeMap.value[noteToTrash.parent_id];
        if (parentNote) {
          parentNote.children = parentNote.children.filter(childId => childId !== noteId);
        }
      }

      // 移动笔记及其所有子笔记到垃圾
      moveToTrashRecursive(noteToTrash);

      // 新 noteTreeMap 以发响应式更新
      noteTreeMap.value = { ...noteTreeMap.value };

      // 保存更改到存储
      saveNoteTreeToStorage();

      ElMessage.success('笔记及其子笔记已移动到垃圾箱');
    } catch (error) {
      console.error('移动笔记及其子笔记到垃圾箱失败:', error);
      ElMessage.error('移动笔记及其子笔记到垃圾箱失败');
    }
  }

  // Add a new function to restore a note from trash
  async function restoreNoteFromTrash(noteId) {
    try {
      const noteToRestore = noteTreeMap.value[noteId];
      if (!noteToRestore || !noteToRestore.is_trash) {
        //console.log(`未找到要恢复的笔记，或笔记不在垃圾箱中，ID: ${noteId}`);
        return;
      }

      noteToRestore.is_trash = false;
      noteToRestore.parent_id = '0';  // Restore as a root note

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToStorage();

      ElMessage.success('笔记已从垃圾箱恢复');
    } catch (error) {
      console.error('从垃圾箱恢复笔记失败:', error);
      ElMessage.error('从垃圾箱恢复笔记失败');
    }
  }

  // Add a new function to empty the trash
  async function emptyTrash() {
    try {
      const trashNoteIds = trashNotes.value.map(note => note.id);
      for (const noteId of trashNoteIds) {
        await deleteNote(noteId, true);
      }
      ElMessage.success('垃圾箱已清空');
    } catch (error) {
      console.error('清空垃圾箱失败:', error);
      ElMessage.error('清空垃圾箱失败');
    }
  }

  async function toggleFavorite(noteId) {
    try {
      const note = noteTreeMap.value[noteId]
      if (note) {
        if (note.is_trash) {
          ElMessage.warning('不能收藏垃圾箱中的笔记')
          return
        }
        note.is_favorite = !note.is_favorite
        await updateNote(note)
        ElMessage.success(note.is_favorite ? '已添加到收藏夹' : '已从收藏夹移除')
      } else {
        ElMessage.error('笔记不存在')
      }
    } catch (error) {
      console.error('切换收藏状态失败:', error)
      ElMessage.error('切换收藏状态失败')
    }
  }

  async function getAllNotes() {
    try {
      return await db.notes.toArray()
    } catch (error) {
      console.error('Failed to get all notes:', error)
      throw error
    }
  }

  function saveCursorPosition(noteId, position) {
    //console.log('保存光标位置:', noteId, position);
    cursorPositions.value[noteId] = position
  }

  function getCursorPosition(noteId) {
    //console.log('获光标位置:', noteId, cursorPositions.value[noteId]);
    return cursorPositions.value[noteId] || null
  }

  function removeCursorPosition(noteId) {
    //console.log('删除光标位置:', noteId, cursorPositions.value[noteId]);
    delete cursorPositions.value[noteId]
  }

  function selectAllNotes() {
    const allNoteIds = Object.keys(noteTreeMap.value).filter(id => !noteTreeMap.value[id].is_trash);
    selectedNotes.value = allNoteIds;
  }

  const expandedNodes = ref({})

  function setExpandedNode(nodeId, isExpanded) {
    //console.log('Setting expanded node:', nodeId, isExpanded)
    expandedNodes.value[nodeId] = isExpanded
  }

  function getExpandedNode(nodeId) {
    //console.log('获取节点",nodeId,"的展开状态:', expandedNodes.value[nodeId])
    return expandedNodes.value[nodeId] || false
  }

  function saveExpandedState() {
    //console.log('Saving expanded state:', expandedNodes.value)
    localStorage.setItem('expanded-nodes', JSON.stringify(expandedNodes.value))
  }

  function loadExpandedState() {
    //console.log('获取展开状态')
    const savedState = localStorage.getItem('expanded-nodes')
    if (savedState) {
      expandedNodes.value = JSON.parse(savedState)
      //console.log('获取到的展开状态:',expandedNodes.value)
    }
  }

  // 添加新方法来切换笔记的知识库状态
  async function toggleKnowledgeBaseStatus(noteId) {
    try {
      const note = noteTreeMap.value[noteId];
      if (note) {
        note.is_in_knowledge_base = !note.is_in_knowledge_base;
        if (note.is_in_knowledge_base) {
          await ragStore.addDocumentToVectorStore(noteId);
        } else {
          await ragStore.removeDocumentFromVectorStore(noteId);
        }
        await updateNote(note);
        ElMessage.success(note.is_in_knowledge_base ? '已添加到知识库' : '已从知识库移除');
      }
    } catch (error) {
      console.error('切换知识库状态失败:', error);
      ElMessage.error('切换知识库状态失败');
    }
    console.log("切换知识库状态后:",noteTreeMap.value[noteId])
  }

  async function copyNote(noteId) {
    try {
      const originalNote = noteTreeMap.value[noteId]
      if (!originalNote) {
        throw new Error('Note not found')
      }

      const newNote = {
        ...originalNote,
        id: uuidv4(),
        title: `${originalNote.title} (复制)`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        children: []
      }

      const addedNote = await addNote(newNote)
      noteContents.value[addedNote.id] = JSON.parse(JSON.stringify(noteContents.value[noteId]))
      saveNoteTreeToStorage()

      return addedNote
    } catch (error) {
      console.error('Failed to copy note:', error)
      throw error
    }
  }

  async function moveNote(noteId, targetParentId) {
    try {
      if (noteId === targetParentId) {
        throw new Error('不能将笔记移动到自身下')
      }

      const noteToMove = noteTreeMap.value[noteId]
      const targetParent = noteTreeMap.value[targetParentId]

      if (!noteToMove) {
        throw new Error('要移动的笔记不存在')
      }

      if (!targetParent) {
        throw new Error('目标父笔记不存在')
      }

      // 检查是否试图将笔记移动到其子笔记下
      let currentParent = targetParent
      while (currentParent) {
        if (currentParent.id === noteId) {
          throw new Error('不能将笔记移动到其子笔记下')
        }
        currentParent = noteTreeMap.value[currentParent.parent_id]
      }

      // 从原父笔记的children中移除
      if (noteToMove.parent_id !== '0') {
        const originalParent = noteTreeMap.value[noteToMove.parent_id]
        originalParent.children = originalParent.children.filter(child => child.id !== noteId)
      }

      // 更新笔记的parent_id
      noteToMove.parent_id = targetParentId

      // 将笔记添加到新父笔记的children中
      if (!targetParent.children) {
        targetParent.children = []
      }
      targetParent.children.push(noteToMove)

      // 更新noteTreeMap以触发响应式更新
      noteTreeMap.value = { ...noteTreeMap.value }

      // 保存更改到存储
      saveNoteTreeToStorage()

    } catch (error) {
      console.error('移动笔记失败:', error)
      throw error
    }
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
    createNote,
    createNewNote,
    closeAllNotes,
    trashNotes,
    moveNoteToTrash,
    restoreNoteFromTrash,
    emptyTrash,
    favoriteNotes,
    allFavoriteNotes,
    toggleFavorite,
    getAllNotes,
    currentNote,
    cursorPositions,
    saveCursorPosition,
    getCursorPosition,
    removeCursorPosition,
    moveNoteToTrashAndChildren,
    selectAllNotes,
    treeData,
    openNoteById,
    expandedNodes,
    setExpandedNode,
    getExpandedNode,
    saveExpandedState,
    loadExpandedState,
    noteContents,  // 新增：暴露 noteContents
    createSubNote,
    toggleKnowledgeBaseStatus,  // 添加新方法到返回对象
    copyNote,
    moveNote,
  }
})
