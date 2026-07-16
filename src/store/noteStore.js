import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref, computed, toRaw } from 'vue'
import { ElMessage } from 'element-plus'
import { useNoteOverviewStore } from './noteOverviewStore'
import { useDocChatStore } from './docChatStore'
import { useRagStore } from './ragStore'
import { useGlobalStore } from './globalStore'
import { v4 as uuidv4 } from 'uuid'  // 添加这行导入
import { useSearchStore } from './searchStore'  // 添加这行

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
  const searchStore = useSearchStore()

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
    const rootNotes = [];
    const childrenMap = new Map();

    // 只处理非垃圾箱的笔记
    allNotes.forEach(note => {
      if (!note.is_trash) {
        if (note.parent_id === '0') {  // 确保使用字符串 '0'
          rootNotes.push({ ...note });
        } else {
          if (!childrenMap.has(note.parent_id)) {
            childrenMap.set(note.parent_id, []);
          }
          childrenMap.get(note.parent_id).push({ ...note });
        }
      }
    });

    // 递归构建树结构
    function addChildren(node) {
      const children = childrenMap.get(node.id) || [];
      return {
        ...node,
        children: children.map(child => addChildren(child))
      };
    }

    return rootNotes.map(note => addChildren(note));
  });

  async function initializeNoteTree() {

    try {
      //noteTreeMap.value = {}
      //noteContents.value = {} 
      //openNotes.value = []
      //selectedNotes.value = []
    
      //currentNoteId.value = null
      //isInitialized.value = false
      //isSelectionMode.value = false
      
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
          is_trash: note.is_trash || false,
          is_in_knowledge_base: note.is_in_knowledge_base || false,
          is_favorite: note.is_favorite || false
        }
      })
      noteTreeMap.value = treeMap
      saveNoteTreeToLocalStorage()
    } catch (error) {
      console.error('Failed to fetch notes:', error)
      ElMessage.error('Failed to load notes from database')
    }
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
  function updateNoteToLocalStorage(noteId, field, updatedData, timestamp) {
    const storedTreeMap = JSON.parse(localStorage.getItem(NOTE_TREE_KEY) || '{}')
    if (storedTreeMap[noteId]) {
      if (field === 'All') {
        const { content, ...updatedDataWithoutContent } = updatedData
        storedTreeMap[noteId] = {
          ...storedTreeMap[noteId],
          ...updatedDataWithoutContent,
          updated_at: timestamp
        }
      } else if (field === 'content') {
        storedTreeMap[noteId].updated_at = timestamp
      } else {
        storedTreeMap[noteId][field] = updatedData
        storedTreeMap[noteId].updated_at = timestamp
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
  async function updateNoteToDatabase(noteId, field, updatedData, timestamp) {
    try {
      const note = await db.notes.get(noteId)
      
      if (note) {
        let updatedNote = { ...note }
        
        if (field === 'All') {
          // 处理表格的 colwidth 数组
          const processedContent = processTableAttributes(updatedData.content)
          updatedNote = {
            ...updatedData,
            content: processedContent,
            updated_at: timestamp
          }
        } else if (field === 'content') {
          // 处理表格的 colwidth 数组
          updatedNote.content = processTableAttributes(updatedData)
          updatedNote.updated_at = timestamp
        } else {
          updatedNote[field] = updatedData
          updatedNote.updated_at = timestamp
        }
        await db.notes.update(noteId, updatedNote)
      }
    } catch (error) {
      console.error('更新数据库失败，详细信息：', error)
      ElMessage.error('Failed to save note to database')
    }
  }

  // 新增：处理表格属性的辅助函数
  function processTableAttributes(content) {
    if (!content) return content
    
    const processNode = (node) => {
      if (node.type === 'table') {
        // 如果存在 colwidth 属性且是数组，转换为字符串
        if (node.attrs && Array.isArray(node.attrs.colwidth)) {
          node.attrs.colwidth = JSON.stringify(node.attrs.colwidth)
        }
      }
      
      // 递归处理子节点
      if (node.content) {
        node.content = node.content.map(processNode)
      }
      
      return node
    }

    return processNode(JSON.parse(JSON.stringify(content)))
  }

  // 实时增量更新笔记系统
  // 首先更新内存数据noteTreeMap，然后更新本地存储，最后更新数据库
  // 注意：增量更新不会更新noteTreeMap的children，只会更新noteTreeMap本
  async function updateNoteInEditor(noteId, field, updatedData) {
    try {
      const note = noteTreeMap.value[noteId]
      if (note) {
        const newTimestamp = new Date().toISOString()
        
        if (field === 'content') {
          // Update content and timestamp in memory
          noteContents.value[noteId] = updatedData
          note.updated_at = newTimestamp
        } else {
          const oldValue = note[field]
          note[field] = typeof updatedData === 'string' ? updatedData.trim() : updatedData
          note.updated_at = newTimestamp
          
          if (field === 'title' && oldValue !== updatedData.trim()) {
            noteTreeMap.value = { ...noteTreeMap.value }
          }
        }

        // Always pass the new timestamp to storage updates
        updateNoteToLocalStorage(noteId, field, updatedData, newTimestamp)
        await updateNoteToDatabase(noteId, field, updatedData, newTimestamp)
      }
    } catch (error) {
      console.error('更新笔记失败：', error)
      throw error
    }
  }

  function createEmptyContent() {
    const emptyContent = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: []
      }]
    }
    return emptyContent
  }

  // 创建新笔记
  async function createNote(parentId = null, title = 'New Note') {
    try {
      const timestamp = new Date().toISOString();
      const newNote = {
        id: uuidv4(),
        title: title,
        parent_id: parentId || '0',
        created_at: timestamp,
        updated_at: timestamp,
        is_trash: false,
        is_in_knowledge_base: false,
        is_favorite: false
      };

      const content = createEmptyContent();

      // 更新内存中的数据结构
      noteTreeMap.value[newNote.id] = newNote;
      noteContents.value[newNote.id] = content;

      // 存储到数据库
      const noteForDB = {
        ...newNote,
        content
      };

      await db.notes.add(noteForDB);

      // 更新 localStorage（移除 children）
      const storedTreeMap = JSON.parse(localStorage.getItem(NOTE_TREE_KEY) || '{}');
      storedTreeMap[newNote.id] = newNote;
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(storedTreeMap));


      return newNote.id;
    } catch (error) {
      console.error('Failed to create note:', error);
      ElMessage.error('Failed to create note');
      throw error;
    }
  }



  async function openNote(note) {
    if (!note || !note.id) return

    // 若该笔记尚未打开：加载内容并新建 tab
    if (!openNotes.value.some(n => n.id === note.id)) {
      // 1. 首先加载笔记内容
      if (!noteContents.value[note.id]) {
        noteContents.value[note.id] = await getNoteContent(note.id)
      }
      // 2. 内容加载完成后，再新增 tab
      openNotes.value.push({ ...note })
    }

    // 无论是新开还是已打开，都要切到该笔记的 tab（修复：已打开时点链接无法跳转）
    setCurrentNote(note.id)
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
        // 从搜索索引中移除
        await searchStore.handleNoteUpdate(noteId, 'title', '')
        await searchStore.handleNoteUpdate(noteId, 'content', '')
        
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

      // 获取所有子笔记
      const childNotes = Object.values(noteTreeMap.value)
        .filter(note => note.parent_id === noteId);

      // 更新子笔记的 parent_id 为原笔记的 parent_id
      childNotes.forEach(childNote => {
        childNote.parent_id = noteToTrash.parent_id;
      });

      // 更新被删除笔记的状态
      noteToTrash.is_trash = true;
      noteToTrash.parent_id = '0';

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

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

      ElMessage.success('笔记已从垃圾箱恢复');
    } catch (error) {
      console.error('从垃圾箱恢复笔记失败:', error);
      ElMessage.error('从垃圾箱恢复笔记失败');
    }
  }

  // 3. 化清空垃圾箱的方法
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
        
        // 2.3 删除相关联数据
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
        await updateNoteInEditor(noteId, 'is_favorite', !note.is_favorite);
        ElMessage.success(note.is_favorite ? '已添加到收藏夹' : '已从收藏夹移除');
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

  async function getKnowledgeBaseNotesWithContent() {
    const notes = await getAllNotes()
    const activeNotes = notes.filter(note => note.is_in_knowledge_base && !note.is_trash)
    const result = []

    for (const note of activeNotes) {
      result.push({
        ...note,
        content: await getNoteContent(note.id),
      })
    }

    return result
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

  // 添加新的状态
  const processingNotes = ref(new Set());
  
  async function toggleKnowledgeBaseStatus(noteId) {
    try {
      const note = noteTreeMap.value[noteId];
      if (note) {
        const newStatus = !note.is_in_knowledge_base;
        if (newStatus) {
          processingNotes.value.add(noteId);
          await ragStore.addDocumentToVectorStore(noteId);
          // 状态更新将由事件处理器处理
        } else {
          await ragStore.removeDocumentFromVectorStore(noteId);
          await updateNoteInEditor(noteId, 'is_in_knowledge_base', false);
        }
      }
    } catch (error) {
      processingNotes.value.delete(noteId);
      console.error('切换知识库状态失败:', error);
      ElMessage.error('切换知识库状态失败');
    }
  }

  async function copyNote(noteId) {
    try {
      const originalNote = noteTreeMap.value[noteId];
      if (!originalNote) {
        throw new Error('原始笔记不存在');
      }

      const originalContent = await getNoteContent(noteId);
      if (!originalContent) {
        throw new Error('无法加载原始笔记内容');
      }

      // 创建新笔记结构，移除 children
      const newNote = {
        id: uuidv4(),
        title: `${originalNote.title} (副本)`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        parent_id: originalNote.parent_id,
        is_trash: originalNote.is_trash,
        is_favorite: originalNote.is_favorite,
        is_in_knowledge_base: originalNote.is_in_knowledge_base
      };

      noteTreeMap.value[newNote.id] = newNote;
      noteContents.value[newNote.id] = JSON.parse(JSON.stringify(originalContent));
      
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

      const copiedContent = await getNoteContent(newNote.id);
      if (!copiedContent || Object.keys(copiedContent).length === 0) {
        throw new Error('复制的笔记内容为空');
      }

      ElMessage.success('笔记复制成功');
      return newNote.id;
    } catch (error) {
      console.error('复制笔记失败:', error);
      ElMessage.error(`复制笔记失败: ${error.message}`);
      throw error;
    }
  }

  async function moveNote(noteId, targetParentId) {
    try {
      if (noteId === targetParentId) {
        throw new Error('不能将笔记移动到自身下');
      }

      const noteToMove = noteTreeMap.value[noteId];
      const targetParent = targetParentId === '0' ? null : noteTreeMap.value[targetParentId];

      if (!noteToMove || (targetParentId !== '0' && !targetParent)) {
        throw new Error('笔记不存在');
      }

      // 检查是否试图将笔记移动到其子笔记下
      let currentParentId = targetParentId;
      while (currentParentId !== '0') {
        if (currentParentId === noteId) {
          throw new Error('不能将笔记移动到其子笔记下');
        }
        currentParentId = noteTreeMap.value[currentParentId]?.parent_id || '0';
      }

      // 更新笔记的 parent_id
      noteToMove.parent_id = targetParentId;
      noteTreeMap.value = { ...noteTreeMap.value };
      
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

      ElMessage.success('笔记移动成功');
    } catch (error) {
      console.error('移动笔记失败:', error);
      ElMessage.error(error.message || '移动笔记失败');
      throw error;
    }
  }

  // 新增：按需获取笔记内容的函数
  async function getNoteContent(noteId) {
    if (!noteContents.value[noteId]) {
      try {
        const note = await db.notes.get(noteId)
        if (note && note.content) {
          let content = typeof note.content === 'string' 
            ? JSON.parse(note.content) 
            : note.content
            
          // 转换回数组
          content = restoreTableAttributes(content)
          noteContents.value[noteId] = content
        } else {
          noteContents.value[noteId] = createEmptyContent()
        }
      } catch (error) {
        console.error('获取笔记内容失败：', error)
        return createEmptyContent()
      }
    }
    return noteContents.value[noteId]
  }

  // 新增：恢复表格属性的辅助函数
  function restoreTableAttributes(content) {
    if (!content) return content
    
    const processNode = (node) => {
      if (node.type === 'table') {
        // 如果 colwidth 是字符串，转换回数组
        if (node.attrs && typeof node.attrs.colwidth === 'string') {
          try {
            node.attrs.colwidth = JSON.parse(node.attrs.colwidth)
          } catch (e) {
            console.error('Failed to parse colwidth:', e)
          }
        }
      }
      
      // 递归处理子节点
      if (node.content) {
        node.content = node.content.map(processNode)
      }
      
      return node
    }

    return processNode(JSON.parse(JSON.stringify(content)))
  }

  // 添加新的批量移动到垃圾箱方法
  async function batchMoveToTrash(noteIds) {
    try { 
      // 批量处理所有笔记
      for (const noteId of noteIds) {
        const noteToTrash = noteTreeMap.value[noteId];
        if (!noteToTrash) continue;

        // 获取所有子笔记
        const childNotes = Object.values(noteTreeMap.value)
          .filter(note => note.parent_id === noteId);

        // 更新子笔记的 parent_id 为原笔记 parent_id
        childNotes.forEach(childNote => {
          childNote.parent_id = noteToTrash.parent_id;
        });

        // 更新被删除笔记的状态
        noteToTrash.is_trash = true;
        noteToTrash.parent_id = '0';
        
        // 关闭笔记
        closeNote(noteId);
      }

      // 所有笔记处理完成后，只进行一次更新操作
      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

    } catch (error) {
      console.error('批量移动笔记到垃圾箱失败:', error);
      throw error;
    }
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
    getKnowledgeBaseNotesWithContent,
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
    batchMoveToTrash,
    processingNotes,
  }
})





