import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref } from 'vue'

// 定义数据库
const db = new Dexie('NotesDB')
// 定义数据库结构：版本1，包含notes和tags两个对象存储
db.version(1).stores({
  notes: '++id, title, content, created_at, updated_at, parent_id',
  tags: '++id, name'
})

// 数据库名称
const DB_NAME = 'NotesDB'
// 数据库版本
const DB_VERSION = 1

/**
 * 清理并标准化笔记数据
 * @param {Object} note - 笔记对象
 * @returns {Object} 标准化后的笔记对象
 */
function sanitizeNote(note) {
  return {
    id: note.id,
    title: note.title || '', // 标题默认为空字符串
    content: note.content || '', // 内容默认为空字符串
    created_at: note.created_at || new Date().toISOString(), // 创建时间默认为当前时间
    updated_at: note.updated_at || new Date().toISOString(), // 更新时间默认为当前时间
    parent_id: note.parent_id === undefined ? 0 : note.parent_id, // 修改这里，默认为 0
  };
}

// 定义并导出笔记存储
export const useNoteStore = defineStore('notes', () => {
  const notes = ref([]); // 所有笔记的引用
  const tags = ref([]); // 所有标签的引用
  const openNotes = ref([]); // 当前打开的笔记的引用
  const activeTab = ref(null); // 当前激活的标签

  /**
   * 获取所有笔记
   */
  async function fetchNotes() {
    try {
      notes.value = await db.notes.toArray(); // 从数据库中获取所有笔记
      console.log('获取到的笔记:', notes.value);
    } catch (error) {
      console.error('获取笔记失败:', error);
      throw error;
    }
  }

  /**
   * 获取所有标签
   */
  async function fetchTags() {
    try {
      tags.value = await db.tags.toArray(); // 从数据库中获取所有标签
      console.log('获取到的标签:', tags.value);
    } catch (error) {
      console.error('获取标签失败:', error);
      throw error;
    }
  }

  /**
   * 添加新笔记
   * @param {Object} note - 笔记对象
   * @param {number|null} parentId - 父笔记ID
   * @returns {Promise<Object>} 添加的笔记对象
   */
  async function addNote(note, parentId = 0) { // 修改默认值为 0
    try {
      const sanitizedNote = sanitizeNote({ ...note, parent_id: parentId }); // 标准化笔记数据
      delete sanitizedNote.id; // 删除ID属性，因为数据库会自动生成
      const id = await db.notes.add(sanitizedNote); // 将笔记添加到数据库
      sanitizedNote.id = id; // 将生成的ID赋值给笔记对象
      notes.value.push(sanitizedNote); // 将笔记添加到笔记列表
      console.log('添加的笔记:', sanitizedNote);
      return sanitizedNote;
    } catch (error) {
      console.error('添加笔记失败:', error);
      throw error;
    }
  }

  /**
   * 更新笔记
   * @param {Object} note - 笔记对象
   */
  async function updateNote(note) {
    try {
      const sanitizedNote = sanitizeNote(note); // 标准化笔记数据
      await db.notes.put(sanitizedNote); // 更新数据库中的笔记

      const index = notes.value.findIndex(n => n.id === sanitizedNote.id); // 查找笔记在列表中的索引
      if (index !== -1) {
        notes.value[index] = sanitizedNote; // 更新笔记列表中的笔记
      } else {
        console.warn('在笔记数组中未找到笔记:', sanitizedNote.id);
      }

      const openIndex = openNotes.value.findIndex(n => n.id === sanitizedNote.id); // 查找笔记在打开笔记列表中的索引
      if (openIndex !== -1) {
        openNotes.value[openIndex] = sanitizedNote; // 更新打开笔记列表中的笔记
      } else {
        console.warn('在打开笔记数组中未找到笔记:', sanitizedNote.id);
      }

      console.log('更新的笔记:', sanitizedNote);
    } catch (error) {
      console.error('更新笔记失败:', error);
      throw error;
    }
  }

  /**
   * 计算被删除的子笔记数量
   * @param {number} parentId - 父笔记ID
   * @returns {Promise<number>} 被删除的子笔记数量
   */
  async function countDeletedChildren(parentId) {
    let count = 0;
    const children = await db.notes.where('parent_id').equals(parentId).toArray();
    for (const child of children) {
      count += 1 + await countDeletedChildren(child.id);
    }
    return count;
  }

  /**
   * 删除笔记
   * @param {number} noteId - 要删除的笔记ID
   * @param {boolean} deleteChildren - 是否删除所有子笔记，默认为false
   */
  async function deleteNote(noteId, deleteChildren = false) {
    try {
      const noteToDelete = await db.notes.get(noteId);
      if (!noteToDelete) {
        console.warn('要删除的笔记不存在:', noteId);
        return;
      }

      let deletedCount = 1;
      const deletedNoteIds = [noteId];

      if (deleteChildren) {
        // 递归删除所有子笔记
        async function deleteChildrenRecursively(parentId) {
          const children = await db.notes.where('parent_id').equals(parentId).toArray();
          for (const child of children) {
            await deleteChildrenRecursively(child.id);
            await db.notes.delete(child.id);
            deletedCount++;
            deletedNoteIds.push(child.id);
          }
        }
        await deleteChildrenRecursively(noteId);
      } else {
        // 将直接子笔记重新分配给被删除笔记的父笔记
        const childNotes = await db.notes.where('parent_id').equals(noteId).toArray();
        for (const child of childNotes) {
          await db.notes.update(child.id, { parent_id: noteToDelete.parent_id });
        }
      }

      // 删除当前笔记
      await db.notes.delete(noteId);

      // 更新本地状态
      await fetchNotes();

      // 从打开笔记列表中移除被删除的笔记
      openNotes.value = openNotes.value.filter(note => !deletedNoteIds.includes(note.id));

      // 检查并更新激活的标签
      if (deletedNoteIds.includes(parseInt(activeTab.value))) {
        if (openNotes.value.length > 0) {
          // 如果还有其他打开的笔记，激活第一个笔记
          const nextNote = openNotes.value[0];
          setActiveTab(nextNote.id.toString());
        } else {
          // 如果没有其他打开的笔记，清除激活的标签
          setActiveTab(null);
        }
      }

      console.log(`删除操作完成。类型: ${deleteChildren ? '级联删除' : '单笔记删除'}。主笔记ID: ${noteId}。总计删除笔记数: ${deletedCount}`);
    } catch (error) {
      console.error(`删除笔记失败。笔记ID: ${noteId}，删除类型: ${deleteChildren ? '级联删除' : '单笔记删除'}`, error);
      throw error;
    }
  }

  /**
   * 打开笔记
   * @param {Object} note - 笔记对象
   */
  function openNote(note) {
    if (!openNotes.value.some(n => n.id === note.id)) {
      openNotes.value.push(sanitizeNote(note)); // 将笔记添加到打开笔记列表
      console.log('打开的笔记:', note);
    }
  }

  /**
   * 关闭笔记
   * @param {number} noteId - 笔记ID
   * @param {boolean} saveChanges - 是否保存更改
   */
  async function closeNote(noteId, saveChanges = true) {
    try {
      const noteToCloseIndex = openNotes.value.findIndex(n => n.id === noteId);
      if (noteToCloseIndex === -1) {
        console.warn('要关闭的笔记不在打开列表中:', noteId);
        return;
      }

      const noteToClose = openNotes.value[noteToCloseIndex];
      if (saveChanges) {
        // 获取数据库中最新的笔记数据
        const latestNote = await db.notes.get(noteId);
        if (latestNote) {
          // 只更新内容和标题，保留最新的 parent_id
          await updateNote({
            ...latestNote,
            title: noteToClose.title,
            content: noteToClose.content,
            updated_at: new Date().toISOString()
          });
        } else {
          console.warn('要关闭的笔记在数据库中不存在:', noteId);
        }
      }

      openNotes.value.splice(noteToCloseIndex, 1);
      if (activeTab.value === noteId.toString()) {
        setActiveTab(null);
      }

      console.log('关闭的笔记ID:', noteId);
    } catch (error) {
      console.error('关闭笔记失败:', error);
      throw error;
    }
  }

  /**
   * 根据ID获取笔记
   * @param {number} id - 笔记ID
   * @returns {Promise<Object>} 笔记对象
   */
  async function getNoteById(id) {
    try {
      return await db.notes.get(id); // 从数据库中获取笔记
    } catch (error) {
      console.error('根据ID获取笔记失败:', error);
      throw error;
    }
  }

  /**
   * 构建笔记树
   * @param {Array} notes - 笔记数组
   * @returns {Array} 根笔记数组
   */
  function buildNoteTree(notes) {
    const noteMap = new Map();
    const rootNotes = [];

    for (const note of notes) {
      noteMap.set(note.id, { ...note, children: [] });
    }

    for (const note of noteMap.values()) {
      if (note.parent_id === 0) { // 修改这里，检查 parent_id 是否为 0
        rootNotes.push(note);
      } else {
        const parent = noteMap.get(note.parent_id);
        if (parent) {
          parent.children.push(note);
        }
      }
    }

    return rootNotes;
  }

  /**
   * 设置激活标签
   * @param {string} tabId - 标签ID
   */
  function setActiveTab(tabId) {
    activeTab.value = tabId;
  }

  /**
   * 清空笔记数据库
   */
  async function clearAllNotes() {
    try {
      await db.notes.clear();
      notes.value = [];
      openNotes.value = [];
      activeTab.value = null;
      console.log('笔记数据库已清空');
    } catch (error) {
      console.error('清空笔记数据库失败:', error);
      throw error;
    }
  }

  return {
    notes,
    tags,
    openNotes,
    activeTab,
    fetchNotes,
    fetchTags,
    addNote,
    updateNote,
    deleteNote,
    openNote,
    closeNote,
    getNoteById,
    buildNoteTree,
    setActiveTab,
    clearAllNotes,
  };
});