import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref, computed, toRaw } from 'vue'
import { ElMessage } from 'element-plus'
import { useNoteOverviewStore } from './noteOverviewStore'
import { useDocChatStore } from './docChatStore'
import { useRagStore } from './ragStore'
import { useGlobalStore } from './globalStore'
import { v4 as uuidv4 } from 'uuid'  // 添加这行导入

const db = new Dexie('NotesDB')
db.version(2).stores({
  notes: '++id, title, content, created_at, updated_at, parent_id, is_trash, is_in_knowledge_base, is_favorite',
})

const NOTE_TREE_KEY = 'note-tree-structure'

export const useNoteStore = defineStore('notes', () => {
  const ragStore = useRagStore()
  const noteOverviewStore = useNoteOverviewStore()
  const docChatStore = useDocChatStore()
  const globalStore = useGlobalStore()

  const noteTreeMap = ref({})
  const noteContents = ref({})  // 保留这个，但初始化时不会填充所有内容
  const openNotes = ref([])
  const selectedNotes = ref([])

  const currentNoteId = ref(null)
  const isInitialized = ref(false)
  const isSelectionMode = ref(false)
  const currentNote = computed(() => {
    if (!currentNoteId.value) return null
    return noteTreeMap.value[currentNoteId.value] || null
  })

  const rootNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.parent_id === 0 && !note.is_trash)
  })

  // Add a new computed property for trash notes
  const trashNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.is_trash)
  })

  const favoriteNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.is_favorite && !note.is_trash)
  })


  const treeData = computed(() => {
    const allNotes = Object.values(noteTreeMap.value);
    const noteMap = new Map();
    const rootNotes = [];

    // First pass: create a map of all notes
    for (const note of allNotes) {
      const { id, title, parent_id, is_favorite, is_trash } = note;
      const noteWithChildren = { id, title, parent_id, is_favorite, is_trash, children: [] };
      noteMap.set(id, noteWithChildren);
      
      if (parent_id === '0' && !is_trash) {
        rootNotes.push(noteWithChildren);
      }
    }

    // Second pass: build the tree structure
    for (const note of noteMap.values()) {
      if (note.parent_id !== '0') {
        const parent = noteMap.get(note.parent_id);
        if (parent && !parent.is_trash) {
          parent.children.push(note);
        } else if (!note.is_trash) {
          rootNotes.push(note);
        }
      }
    }

    return rootNotes;
  });

  async function initializeNoteTree() {
    try {
      const treeStructure = localStorage.getItem(NOTE_TREE_KEY)
      if (treeStructure) {
        noteTreeMap.value = JSON.parse(treeStructure)
      } else {
        await loadNotesFromDB()
      }
    } catch (error) {
      console.error('Error loading note tree, loading from database...', error)
    }
    isInitialized.value = true
  }

  async function loadNotesFromDB() {
    try {
      const notes = await db.notes.toArray()
      const treeMap = {}
      notes.forEach(note => {
        const { content, ...noteWithoutContent } = note
        treeMap[note.id] = { 
          ...noteWithoutContent, 
          children: [],
          is_trash: note.is_trash || false,
          is_in_knowledge_base: note.is_in_knowledge_base || false,
          is_favorite: note.is_favorite || false
        }
      })
      noteTreeMap.value = treeMap
      buildTreeStructure()
      saveNoteTreeToLocalStorage()
    } catch (error) {
      console.error('Failed to fetch notes:', error)
      ElMessage.error('Failed to load notes from database')
    }
  }

  function buildTreeStructure() {
    Object.values(noteTreeMap.value).forEach(note => {
      if (note.parent_id !== '0') {
        const parent = noteTreeMap.value[note.parent_id];
        if (parent) {
          if (!parent.children) parent.children = [];
          parent.children.push(note.id); // 只存储 ID
        }
      }
    });
  }

  // 功能：将内存中的noteTreeMap保存到localStorage
  // 步骤：
  // 1. 将noteTreeMap深拷贝到plainNoteTreeMap
  // 2. 将plainNoteTreeMap转换为JSON字符串
  // 3. 将JSON字符串保存到localStorage中
  function saveNoteTreeToLocalStorage() {
    try {
      const plainNoteTreeMap = JSON.parse(JSON.stringify(noteTreeMap.value))
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(plainNoteTreeMap))
    } catch (error) {
      console.error('Failed to save note tree to local storage:', error)
      ElMessage.error('Failed to save notes to local storage')
    }
  }
  

  // 功能：将内存中的noteTreeMap同步到本地的dexie数据库
  // 步骤：
  // 1. 将noteTreeMap转换为数组notesToSync
  // 2. 遍历notesToSync，根据id判断是否存在，如果存在则更新，不存在则添加
  // 3. 删除数据库中不存在于noteTreeMap中的笔记
  async function syncNotesToDatabase() {
    try {
      const notesToSync = Object.values(noteTreeMap.value).map(note => {
        // 创建一个新的对象，只包含需要存储的字段
        const content = toRaw(noteContents.value[note.id])  // 使用 toRaw 确保内容是普通对象
        const noteForDB = {
          id: note.id,
          title: note.title,
          created_at: note.created_at,
          updated_at: note.updated_at,
          parent_id: note.parent_id,
          is_trash: Boolean(note.is_trash),
          is_in_knowledge_base: Boolean(note.is_in_knowledge_base),
          is_favorite: Boolean(note.is_favorite),
          // 确保内容格式正确
          content: content || createEmptyContent()
        }
        return noteForDB
      })

      await db.transaction('rw', db.notes, async () => {
        const existingIds = await db.notes.toCollection().primaryKeys()
        const existingIdSet = new Set(existingIds)

        for (const note of notesToSync) {
          if (existingIdSet.has(note.id)) {
            // 更新现有笔记时，保留现有内容（如果新内容不存在）
            const existingNote = await db.notes.get(note.id)
            const updatedNote = {
              ...note,
              content: note.content || existingNote.content || createEmptyContent()
            }
            await db.notes.update(note.id, updatedNote)
          } else {
            await db.notes.add(note)
          }
          existingIdSet.delete(note.id)
        }

        // 删除不存在的笔记
        for (const idToDelete of existingIdSet) {
          await db.notes.delete(idToDelete)
        }
      })
    } catch (error) {
      console.error('Failed to sync notes to database:', error)
      ElMessage.error('Failed to sync notes to database')
    }
  }

  // 功能：将内存中的单个笔记noteTreeMap的指定字段或完整笔记结构同步到本地的localStorage
  // 步骤：
  // 1. 从localStorage中获取noteTreeMap
  // 2. 更新noteTreeMap中指定笔记的指定字段或完整笔记结构
  // 3. 将更新后的noteTreeMap保存到localStorage中
  // 注意：由于保存笔记树的localStorage的结构只有一个键值对，所以更新时需要遍历整个noteTreeMap
  function updateNoteToLocalStorage(noteId, field, updatedData) {
    const storedTreeMap = JSON.parse(localStorage.getItem(NOTE_TREE_KEY) || '{}')
    if (storedTreeMap[noteId]) {
      if (field === 'All') {
        // 更新整个笔记对象，但不包括内容
        const { content, ...updatedDataWithoutContent } = updatedData
        storedTreeMap[noteId] = {
          ...storedTreeMap[noteId],
          ...updatedDataWithoutContent,
          updated_at: new Date().toISOString()
        }
      } else if (field === 'content') {
        // 不在 localStorage 中存储内容
        return
      } else {
        storedTreeMap[noteId][field] = updatedData
        storedTreeMap[noteId].updated_at = new Date().toISOString()
      }
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(storedTreeMap))
    }
  }
  

  // 功能：将内存中的单个笔记noteTreeMap的指定字段或完整笔记同步到本地的dexie数据库
  // 步骤：
  // 1. 数据库中获取指定笔记
  // 2. 更新指定字或完整笔记
  // 3. 更新updated_at
  // 4. 更新数据库
  async function updateNoteToDatabase(noteId, field, updatedData) {
    try {
      const note = await db.notes.get(noteId)
      
      if (note) {
        let updatedNote = { ...note }
        
        if (field === 'All') {
          updatedNote = {
            ...updatedData,
            content: noteContents.value[noteId] || createEmptyContent(),
            updated_at: new Date().toISOString()
          }
        } else if (field === 'content') {
          updatedNote.content = updatedData
          updatedNote.updated_at = new Date().toISOString()
        } else {
          updatedNote[field] = updatedData
          updatedNote.updated_at = new Date().toISOString()
        }
        await db.notes.update(noteId, updatedNote)
      }
    } catch (error) {
      console.error('更新数据库失败，详细信息：', {
        noteId,
        field,
        updatedData,
        error
      })
      ElMessage.error('Failed to save note to database')
    }
  }

  // 实时增量更新笔记系统
  // 首先更新内存数据noteTreeMap，然后更新本地存储，最后更新数据库
  // 注意：增量更新不会更新noteTreeMap的children，只会更新noteTreeMap本
  async function updateNoteInEditor(noteId, field, updatedData) {
    try {
      const note = noteTreeMap.value[noteId]
      if (note) {
        if (field === 'content') {
          // 直接赋值，因为传入的 updatedData 已经是普通对象
          noteContents.value[noteId] = updatedData
        } else {
          const oldValue = note[field]
          note[field] = typeof updatedData === 'string' ? updatedData.trim() : updatedData
          note.updated_at = new Date().toISOString()
          
          if (field === 'title' && oldValue !== updatedData.trim()) {
            noteTreeMap.value = { ...noteTreeMap.value }
          }
        }
        updateNoteToLocalStorage(noteId, field, updatedData)
        await updateNoteToDatabase(noteId, field, updatedData)
      }
    } catch (error) {
      console.error('更新笔记失败：', error)
      throw error
    }
  }

  function createEmptyContent() {
    const emptyContent = {
      type: 'doc',
      content: []
    }
    return emptyContent
  }

  // 创建新笔记
  async function createNote(parentId = null, title = 'New Note') {
    try {
      const timestamp = new Date().toISOString()
      // 创建基础笔记对象，确保所有字段都是可序列化的
      const newNote = {
        id: uuidv4(),
        title: title,
        parent_id: parentId || '0', // 确保 parent_id 是字符串
        created_at: timestamp,
        updated_at: timestamp,
        is_trash: false,
        is_in_knowledge_base: false,
        is_favorite: false
      }

      // 创建笔记内容对象
      const content = createEmptyContent()

      // 更新内存中的数据结构
      noteTreeMap.value[newNote.id] = {
        ...newNote,
        children: [] // children 数组只在内存中使用，不存储到数据库
      }
      noteContents.value[newNote.id] = content

      // 存储到数据库���对象（不包含 children）
      const noteForDB = {
        ...newNote,
        content // 直接存储 content 对象
      }

      // 保存到数据库
      await db.notes.add(noteForDB)

      // 更新 localStorage（不包含 content）
      const storedTreeMap = JSON.parse(localStorage.getItem(NOTE_TREE_KEY) || '{}')
      storedTreeMap[newNote.id] = {
        ...newNote,
        children: []
      }
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(storedTreeMap))

      return newNote.id
    } catch (error) {
      console.error('Failed to create note:', error)
      ElMessage.error('Failed to create note')
      throw error
    }
  }



  async function openNote(note) {
    if (note && note.id && !openNotes.value.some(n => n.id === note.id)) {
      // 1. 首先加载笔记内容
      if (!noteContents.value[note.id]) {
        noteContents.value[note.id] = await getNoteContent(note.id)
      }
      
      // 2. 内容加载完成后，再更新 UI 关的状态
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



  async function deleteNote(noteId, deleteChildren = true) {
    try {
      const noteToDelete = noteTreeMap.value[noteId];
      if (!noteToDelete) {
        return;
      }

      if (noteToDelete.is_trash) {
        // Permanently delete the note
        delete noteTreeMap.value[noteId];
        noteContents.value[noteId] = null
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
      noteTreeMap.value = { ...noteTreeMap.value };
      
      await new Promise(resolve => setTimeout(resolve, 0));
      
      saveNoteTreeToLocalStorage()
      syncNotesToDatabase()
      closeNote(noteId);
    } catch (error) {
      console.error(`删除笔记失败，ID: ${noteId}，错误:`, error);
      ElMessage.error('删除笔记失败');
    }
  }

  function closeNote(noteId) {
    openNotes.value = openNotes.value.filter(n => n.id !== noteId)
    if (currentNoteId.value === noteId) {
      const nextNote = openNotes.value[0]
      globalStore.removeCursorPosition(noteId)
      setCurrentNote(nextNote ? nextNote.id : null)
    }
  }

  function setCurrentNote(id) {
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



  async function closeAllNotes() {
    openNotes.value = []
    currentNoteId.value = null
  }

  // Add a new function to move a note to trash
  async function moveNoteToTrashWithoutChildren(noteId) {
    try {
      const noteToTrash = noteTreeMap.value[noteId];
      if (!noteToTrash) return;

      const targetNoteParentNoteId = noteToTrash.parent_id;
      const children = noteToTrash.children || [];

      // 更新父笔记的 children 数组
      if (targetNoteParentNoteId !== '0') {
        const parentNote = noteTreeMap.value[targetNoteParentNoteId];
        if (parentNote) {
          // 从父笔记的 children 中移除被删除的笔记
          parentNote.children = parentNote.children.filter(id => id !== noteId);
          // 将被删除笔记的子笔记添加到父笔记的 children 中
          parentNote.children.push(...children);
        }
      }

      // 更新子笔记的 parent_id
      children.forEach(childId => {
        const childNote = noteTreeMap.value[childId];
        if (childNote) {
          childNote.parent_id = targetNoteParentNoteId;
        }
      });

      // 更新被删除笔记的状态
      noteToTrash.is_trash = true;
      noteToTrash.parent_id = '0';
      noteToTrash.children = [];

      // Save changes
      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();
      closeNote(noteId);

      ElMessage.success('笔记已移入垃圾箱');
    } catch (error) {
      console.error('移动笔记到垃圾箱失败:', error);
      ElMessage.error('移动笔记到垃圾箱失败');
    }
  }


  // 更新 restoreNoteFromTrash 以正确地从垃圾箱恢复笔记
  async function restoreNoteFromTrash(noteId) {
    try {
      const noteToRestore = noteTreeMap.value[noteId];
      if (!noteToRestore || !noteToRestore.is_trash) return;

      const originalState = noteToRestore._originalState;
      let targetParentId = '0';

      if (originalState && originalState.parentId !== '0') {
        const originalParent = noteTreeMap.value[originalState.parentId];
        if (originalParent && !originalParent.is_trash) {
          targetParentId = originalState.parentId;
        }
      }

      noteToRestore.is_trash = false;
      noteToRestore.parent_id = targetParentId;
      delete noteToRestore._originalState;

      if (targetParentId !== '0') {
        const parentNote = noteTreeMap.value[targetParentId];
        if (parentNote) {
          if (!parentNote.children) parentNote.children = [];
          if (!parentNote.children.includes(noteId)) {
            parentNote.children.push(noteId);
          }
        }
      }

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

      ElMessage.success('笔记已从垃圾箱恢复');
    } catch (error) {
      console.error('从垃圾箱恢复笔记失败:', error);
      ElMessage.error('从垃圾箱恢复笔记失败');
    }
  }

  // 3. 优化清空垃圾箱的方法
  async function emptyTrash() {
    try {
      // 1. 获取所有垃圾箱中的笔记
      const trashNoteIds = Object.values(noteTreeMap.value)
        .filter(note => note.is_trash)
        .map(note => note.id);

      if (trashNoteIds.length === 0) {
        ElMessage.info('垃圾箱已经是空的');
        return;
      }

      // 2. 批量删除操作
      await Promise.all(trashNoteIds.map(async (noteId) => {
        // 2.1 删除笔记内容
        delete noteContents.value[noteId];
        
        // 2.2 删除笔记结构
        delete noteTreeMap.value[noteId];
        
        // 2.3 删除相关联��数据
        await noteOverviewStore.deleteNoteOverview(noteId);
        await docChatStore.deleteAssociationsForNote(noteId);
        
        // 2.4 从向量存储中删除
        await window.electronAPI.removeDocumentsFromVectorStore(noteId);
        await window.electronAPI.removeNoteFromVectorStore(noteId);
        
        // 2.5 关闭打开的笔记
        closeNote(noteId);
      }));

      // 3. 触发更新并保存
      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

      ElMessage.success(`已清空垃圾箱（${trashNoteIds.length}个笔记）`);
    } catch (error) {
      console.error('清空垃圾箱失败:', error);
      ElMessage.error('清空垃圾箱失败');
    }
  }

  async function toggleFavorite(noteId) {
    try {
      const note = noteTreeMap.value[noteId];
      if (note) {
        if (note.is_trash) {
          ElMessage.warning('不能收藏垃圾箱中的笔记');
          return;
        }
        await updateNoteProperty(noteId, 'is_favorite', !note.is_favorite);
        ElMessage.success(note.is_favorite ? '已添加到收藏夹' : '已从收藏夹移除');
      } else {
        ElMessage.error('笔记不存在');
      }
    } catch (error) {
      console.error('切换收藏状态失败:', error);
      ElMessage.error('切换收藏状态失败');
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

  function selectAllNotes() {
    const allNoteIds = Object.keys(noteTreeMap.value).filter(id => !noteTreeMap.value[id].is_trash);
    selectedNotes.value = allNoteIds;
  }

  const expandedNodes = ref({})

  function setExpandedNode(nodeId, isExpanded) {
    expandedNodes.value[nodeId] = isExpanded
  }

  function getExpandedNode(nodeId) {
    return expandedNodes.value[nodeId] || false
  }

  function saveExpandedState() {
    localStorage.setItem('expanded-nodes', JSON.stringify(expandedNodes.value))
  }

  function loadExpandedState() {
    const savedState = localStorage.getItem('expanded-nodes')
    if (savedState) {
      expandedNodes.value = JSON.parse(savedState)
    }
  }

  // 添加新方法来切换笔记的知识库态
  async function toggleKnowledgeBaseStatus(noteId) {
    try {
      const note = noteTreeMap.value[noteId];
      if (note) {
        const newStatus = !note.is_in_knowledge_base;
        if (newStatus) {
          await ragStore.addDocumentToVectorStore(noteId);
        } else {
          await ragStore.removeDocumentFromVectorStore(noteId);
        }
        await updateNoteProperty(noteId, 'is_in_knowledge_base', newStatus);
        ElMessage.success(newStatus ? '已添加到知识库' : '已从知识库移除');
      }
    } catch (error) {
      console.error('切换知识库状态失败:', error);
      ElMessage.error('切换知识库状态失败');
    }
  }

  async function copyNote(noteId) {
    try {
      const originalNote = noteTreeMap.value[noteId]
      if (!originalNote) {
        throw new Error('原始笔记不存在')
      }

      const originalContent = await getNoteContent(noteId)
      if (!originalContent) {
        throw new Error('无法加载原始笔记内容')
      }

      // 创建新笔记结构
      const newNote = {
        id: uuidv4(),
        title: `${originalNote.title} (制)`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        parent_id: originalNote.parent_id,
        is_trash: originalNote.is_trash,
        is_favorite: originalNote.is_favorite,
        is_in_knowledge_base: originalNote.is_in_knowledge_base,
        children: [] // 确保初始化为空数组
      }

      // 保存笔记结构
      noteTreeMap.value[newNote.id] = newNote
      
      // 使用 JSON 解析/序列化进行深拷贝
      noteContents.value[newNote.id] = JSON.parse(JSON.stringify(originalContent))
      
      // 保存到存储
      saveNoteTreeToLocalStorage()
      await syncNotesToDatabase()

      // 验证复制是否成功
      const copiedContent = await getNoteContent(newNote.id)
      if (!copiedContent || Object.keys(copiedContent).length === 0) {
        throw new Error('复制的笔记内容为空')
      }

      ElMessage.success('笔记复制成功')
      return newNote.id
    } catch (error) {
      console.error('复制笔记失败:', error)
      ElMessage.error(`复制笔记失败: ${error.message}`)
      throw error
    }
  }

  async function moveNote(noteId, targetParentId) {
    try {
      if (noteId === targetParentId) {
        throw new Error('不能将笔记移动到自身下');
      }

      const noteToMove = noteTreeMap.value[noteId];
      const targetParent = noteTreeMap.value[targetParentId];

      if (!noteToMove || !targetParent) {
        throw new Error('笔记不存在');
      }

      // 检查是否试图将笔记移动到其子笔记下
      let currentParent = targetParent;
      while (currentParent) {
        if (currentParent.id === noteId) {
          throw new Error('不能将笔记移动到其子笔记下');
        }
        currentParent = noteTreeMap.value[currentParent.parent_id];
      }

      // 从原父笔记children中移除
      if (noteToMove.parent_id !== '0') {
        const originalParent = noteTreeMap.value[noteToMove.parent_id];
        originalParent.children = originalParent.children.filter(childId => childId !== noteId);
      }

      // 更新笔记的parent_id
      noteToMove.parent_id = targetParentId;

      // 将笔记ID添加到新父笔记的children中
      if (!targetParent.children) {
        targetParent.children = [];
      }
      targetParent.children.push(noteId);

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      syncNotesToDatabase();

    } catch (error) {
      console.error('移动笔记失败:', error);
      throw error;
    }
  }

  async function updateNoteProperty(noteId, property, value) {
    try {
      const note = noteTreeMap.value[noteId];
      if (!note) {
        throw new Error('笔记不存在');
      }

      note[property] = value;
      noteTreeMap.value = { ...noteTreeMap.value };

      // 更新 openNotes
      const openNoteIndex = openNotes.value.findIndex(n => n.id === noteId);
      if (openNoteIndex !== -1) {
        openNotes.value[openNoteIndex] = { ...openNotes.value[openNoteIndex], [property]: value };
        openNotes.value = [...openNotes.value];
      }

      // 更新父笔��的 children 数组
      if (note.parent_id !== '0') {
        const parentNote = noteTreeMap.value[note.parent_id];
        if (parentNote) {
          const childIndex = parentNote.children.findIndex(child => child.id === noteId);
          if (childIndex !== -1) {
            parentNote.children[childIndex] = { ...parentNote.children[childIndex], [property]: value };
          }
        }
      }

      // 保存到本地存储和数据库
      updateNoteToLocalStorage(noteId, property, value);
      await updateNoteToDatabase(noteId, property, value);

    } catch (error) {
      console.error(`更新笔记属性 ${property} 失败:`, error);
      ElMessage.error(`更新笔记属性 ${property} 失败`);
    }
  }

  // 新增：按需获取笔记内容的函数
  async function getNoteContent(noteId) {
    if (!noteContents.value[noteId]) {
      try {
        const note = await db.notes.get(noteId)
        if (note && note.content) {
          let content
          if (typeof note.content === 'string') {
            content = JSON.parse(note.content)
          } else {
            content = note.content
          }
          noteContents.value[noteId] = content
        } else {
          noteContents.value[noteId] = createEmptyContent()
        }
      } catch (error) {
        console.error('获取笔记内容失败：', error)
        ElMessage.error('Failed to load note content')
        return createEmptyContent()
      }
    }
    return noteContents.value[noteId]
  }


  return {
    treeData,
    noteTreeMap,
    noteContents,  // 新增：暴露 noteContents
    currentNoteId,
    rootNotes,
    isInitialized,
    initializeNoteTree,
    createNote,
    updateNoteInEditor,
    deleteNote,
    openNotes,
    openNote,
    openNoteById,
    closeNote,
    closeAllNotes,
    setCurrentNote,
    clearAllNotes,
    selectedNotes,
    setSelectedNotes,
    batchDeleteNotes,
    isSelectionMode,
    toggleSelectionMode,
    trashNotes,
    moveNoteToTrashWithoutChildren,
    restoreNoteFromTrash,
    emptyTrash,
    favoriteNotes,
    toggleFavorite,
    getAllNotes,
    currentNote,
    selectAllNotes,
    expandedNodes,
    setExpandedNode,
    getExpandedNode,
    saveExpandedState,
    loadExpandedState,
    toggleKnowledgeBaseStatus,  // 添加新方法到返回对象
    copyNote,
    moveNote,
    getNoteContent,
  }
})





