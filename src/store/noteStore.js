import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref, computed, watch } from 'vue'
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

    // First pass: create a map of all notes and identify root notes
    for (const note of allNotes) {
      if (!note.is_trash) {
        const { id, title, parent_id, is_favorite, is_trash } = note;
        const noteWithoutContent = { id, title, parent_id, is_favorite, is_trash, children: [] };
        noteMap.set(id, noteWithoutContent);
        
        if (parent_id === '0') {
          rootNotes.push(noteWithoutContent);
        }
      }
    }

    // Second pass: build the tree structure
    for (const note of noteMap.values()) {
      if (note.parent_id !== '0') {
        const parent = noteMap.get(note.parent_id);
        if (parent) {
          parent.children.push(note);
        }
      }
    }

    return rootNotes;
  });

  async function initializeNoteTree() {
    console.log("初始化笔记树")
    try {
      const treeStructure = localStorage.getItem(NOTE_TREE_KEY)
      if (treeStructure) {
        console.log("从localStorage中加载笔记树")
        noteTreeMap.value = JSON.parse(treeStructure)
      } else {
        console.log("从数据库中加载笔记树")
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
      if (note.parent_id !== 0) {
        const parent = noteTreeMap.value[note.parent_id]
        if (parent) {
          parent.children.push(note)
        }
      }
    })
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
        const noteForDB = {
          id: note.id,
          title: note.title,
          created_at: note.created_at,
          updated_at: note.updated_at,
          parent_id: note.parent_id,
          is_trash: Boolean(note.is_trash),
          is_in_knowledge_base: Boolean(note.is_in_knowledge_base),
          is_favorite: Boolean(note.is_favorite),
          content: noteContents.value[note.id] || createEmptyContent()
        }
        return noteForDB
      })

      await db.transaction('rw', db.notes, async () => {
        const existingIds = await db.notes.toCollection().primaryKeys()
        const existingIdSet = new Set(existingIds)

        for (const note of notesToSync) {
          if (existingIdSet.has(note.id)) {
            await db.notes.update(note.id, note)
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
  // 1. 从数据库中获取指定笔记
  // 2. 更新指定字段或完整笔记
  // 3. 更新updated_at
  // 4. 更新数据库
  async function updateNoteToDatabase(noteId, field, updatedData) {
    try {
      console.log('开始更新数据库，参数：', { noteId, field, updatedData })
      const note = await db.notes.get(noteId)
      
      if (note) {
        let updatedNote = { ...note }
        
        if (field === 'All') {
          console.log('更新整个笔记：', updatedData)
          updatedNote = {
            ...updatedData,
            content: noteContents.value[noteId] || createEmptyContent(),
            updated_at: new Date().toISOString()
          }
        } else if (field === 'content') {
          console.log('更新笔记内容：', updatedData)
          updatedNote.content = JSON.parse(JSON.stringify(updatedData)) // 确保深拷贝
          updatedNote.updated_at = new Date().toISOString()
        } else {
          console.log('更新单个字段：', field, updatedData)
          updatedNote[field] = updatedData
          updatedNote.updated_at = new Date().toISOString()
        }

        console.log('即将保存到数据库的笔记对象：', JSON.stringify(updatedNote))
        await db.notes.update(noteId, updatedNote)
      }
    } catch (error) {
      console.error('更新数据库失败，详细信息：', {
        noteId,
        field,
        updatedData: JSON.stringify(updatedData, null, 2),
        error
      })
      ElMessage.error('Failed to save note to database')
    }
  }

  // 实时增量更新笔记系统
  // 首先更新内存数据noteTreeMap，然后更新本地存储，最后更新数据库
  // 注意：增量更新不会更新noteTreeMap的children，只会更新noteTreeMap本身
  async function updateNoteInEditor(noteId, field, updatedData) {
    console.log('开始更新笔记，参数：', { noteId, field })
    console.log('更新的数据：', updatedData)
    
    try {
      const note = noteTreeMap.value[noteId]
      if (note) {
        if (field === 'content') {
          console.log('更新内容到 noteContents')
          // 确保存储的是纯数据对象
          noteContents.value[noteId] = JSON.parse(JSON.stringify(updatedData))
        } else {
          console.log('更新其他字段到 noteTreeMap')
          const oldValue = note[field]
          note[field] = typeof updatedData === 'string' ? updatedData.trim() : updatedData
          note.updated_at = new Date().toISOString()
          
          if (field === 'title' && oldValue !== updatedData.trim()) {
            noteTreeMap.value = { ...noteTreeMap.value }
          }
        }
        
        console.log('更新 localStorage')
        updateNoteToLocalStorage(noteId, field, updatedData)
        
        console.log('更新数据库')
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
    console.log('创建空内容：', emptyContent)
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

      // 存储到数据库的对象（不包含 children）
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
      
      // 2. 内容加载完成后，再更新 UI 相关的状态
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
      //console.log(`开始删笔记，ID: ${noteId}, 删除子笔记: ${deleteChildren}`);
      const noteToDelete = noteTreeMap.value[noteId];
      if (!noteToDelete) {
        //console.log(`未找到要删除的笔记，ID: ${noteId}`);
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

      //console.log(`强更新 noteTreeMap 以触发 UI 更新`);
      noteTreeMap.value = { ...noteTreeMap.value };
      
      await new Promise(resolve => setTimeout(resolve, 0));
      
      saveNoteTreeToLocalStorage()
      syncNotesToDatabase()

      //console.log(`闭已删除的笔记标签，ID: ${noteId}`);
      closeNote(noteId);

      //console.log(`笔记删除操作完成，ID: ${noteId}`);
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
      // 可以考虑给用一个选择，或者保持收藏状态
      // noteToTrash.is_favorite = false; // 移入垃圾箱时取消收藏

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage()
      syncNotesToDatabase()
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

      // 移动笔记及其所有子笔记到圾
      moveToTrashRecursive(noteToTrash);

      // 新 noteTreeMap 以发响应式更新
      noteTreeMap.value = { ...noteTreeMap.value };

      // 保存更改到存储
      saveNoteTreeToLocalStorage()
      syncNotesToDatabase()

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
      saveNoteTreeToLocalStorage()
      syncNotesToDatabase()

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

      // 确保原始笔记内容已加载，并等待加载完成
      const originalContent = await getNoteContent(noteId)
      if (!originalContent) {
        throw new Error('无法加载原始笔记内容')
      }

      const newNote = {
        is_trash: originalNote.is_trash,
        is_favorite: originalNote.is_favorite,
        is_in_knowledge_base: originalNote.is_in_knowledge_base,
        id: uuidv4(),
        title: `${originalNote.title} (复制)`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        children: [],
        parent_id: originalNote.parent_id
      }

      // 添加newNote笔记结构到内存noteTreeMap，并处理父子结构
      noteTreeMap.value[newNote.id] = newNote
      
      // 复制笔记内容到内存
      noteContents.value[newNote.id] = JSON.parse(JSON.stringify(originalContent))
      
      // 保存到本地存储
      saveNoteTreeToLocalStorage()

      // 保存到数据库，确保包含内容
      await syncNotesToDatabase()

      // 验证复制是否成功
      const copiedContent = await getNoteContent(newNote.id)
      console.log('复制的笔记内容:', copiedContent)
      if (!copiedContent || Object.keys(copiedContent).length === 0) {
        throw new Error('复制的笔记内容为空')
      }

      ElMessage.success('笔记复制成功') 
    } catch (error) {
      console.error('复制笔记失败:', error)
      ElMessage.error(`复制笔记失败: ${error.message}`)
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
      saveNoteTreeToLocalStorage()
      syncNotesToDatabase()

    } catch (error) {
      console.error('移动笔记失败:', error)
      throw error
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

      // 更新父笔记的 children 数组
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
    console.log('获取笔记内容，noteId:', noteId)
    
    if (!noteContents.value[noteId]) {
      try {
        const note = await db.notes.get(noteId)
        console.log('从数据库获取的笔记：', note)
        
        if (note && note.content) {
          let content
          if (typeof note.content === 'string') {
            console.log('内容是字符串，解析为对象')
            content = JSON.parse(note.content)
          } else {
            console.log('内容是对象，直接使用')
            content = note.content
          }
          console.log('处理后的内容：', content)
          noteContents.value[noteId] = content
        } else {
          console.log('创建空内容')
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
    moveNoteToTrash,
    moveNoteToTrashAndChildren,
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





