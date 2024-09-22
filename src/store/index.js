import { defineStore } from 'pinia'
import { openDB } from 'idb'
import { ref } from 'vue'

const DB_NAME = 'NotesDB' // 数据库名称
const DB_VERSION = 1 // 数据库版本

// 单例模式：确保数据库只打开一次
let dbPromise = null;

/**
 * 获取数据库实例
 * @returns {Promise<IDBDatabase>} 数据库实例
 */
async function getDB() {
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      // 创建对象存储空间（Object Store）用于存储笔记
      db.createObjectStore('notes', { keyPath: 'id', autoIncrement: true });
      // 创建对象存储空间（Object Store）用于存储标签
      db.createObjectStore('tags', { keyPath: 'id', autoIncrement: true });
    },
  });
  return dbPromise;
}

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
    parent_id: note.parent_id || null, // 父笔记ID默认为null
  };
}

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
      const db = await getDB();
      notes.value = await db.getAll('notes'); // 从数据库中获取所有笔记
      console.log('Fetched notes:', notes.value);
    } catch (error) {
      console.error('Failed to fetch notes:', error);
      throw error;
    }
  }

  /**
   * 获取所有标签
   */
  async function fetchTags() {
    try {
      const db = await getDB();
      tags.value = await db.getAll('tags'); // 从数据库中获取所有标签
      console.log('Fetched tags:', tags.value);
    } catch (error) {
      console.error('Failed to fetch tags:', error);
      throw error;
    }
  }

  /**
   * 添加新笔记
   * @param {Object} note - 笔记对象
   * @param {number|null} parentId - 父笔记ID
   * @returns {Promise<Object>} 添加的笔记对象
   */
  async function addNote(note, parentId = null) {
    try {
      const db = await getDB();
      const sanitizedNote = sanitizeNote({ ...note, parent_id: parentId }); // 标准化笔记数据
      delete sanitizedNote.id; // 删除ID属性，因为数据库会自动生成
      const id = await db.add('notes', sanitizedNote); // 将笔记添加到数据库
      sanitizedNote.id = id; // 将生成的ID赋值给笔记对象
      notes.value.push(sanitizedNote); // 将笔记添加到笔记列表
      console.log('Added note:', sanitizedNote);
      return sanitizedNote;
    } catch (error) {
      console.error('Failed to add note:', error);
      throw error;
    }
  }

  /**
   * 更新笔记
   * @param {Object} note - 笔记对象
   */
  async function updateNote(note) {
    try {
      const db = await getDB();
      const sanitizedNote = sanitizeNote(note); // 标准化笔记数据
      await db.put('notes', sanitizedNote); // 更新数据库中的笔记

      const index = notes.value.findIndex(n => n.id === sanitizedNote.id); // 查找笔记在列表中的索引
      if (index !== -1) {
        notes.value[index] = sanitizedNote; // 更新笔记列表中的笔记
      } else {
        console.warn('Note not found in notes array:', sanitizedNote.id);
      }

      const openIndex = openNotes.value.findIndex(n => n.id === sanitizedNote.id); // 查找笔记在打开笔记列表中的索引
      if (openIndex !== -1) {
        openNotes.value[openIndex] = sanitizedNote; // 更新打开笔记列表中的笔记
      } else {
        console.warn('Note not found in openNotes array:', sanitizedNote.id);
      }

      console.log('Updated note:', sanitizedNote);
      } catch (error) {
      console.error('Failed to update note:', error);
      throw error;
      }
      }

      /**
      * 删除笔记
      * @param {number} noteId - 笔记ID
      */
      async function deleteNote(noteId) {
      try {
      const db = await getDB();
      await db.delete('notes', noteId); // 从数据库中删除笔记
      notes.value = notes.value.filter(n => n.id !== noteId); // 从笔记列表中移除笔记
      openNotes.value = openNotes.value.filter(n => n.id !== noteId); // 从打开笔记列表中移除笔记
      console.log('Deleted note with ID:', noteId);
      } catch (error) {
      console.error('Failed to delete note:', error);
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
      console.log('Opened note:', note);
      }
      }

      /**
      * 关闭笔记
      * @param {number} noteId - 笔记ID
      * @param {boolean} saveChanges - 是否保存更改
      */
      async function closeNote(noteId, saveChanges = true) {
      try {
      const noteToClose = openNotes.value.find(n => n.id === noteId); // 查找要关闭的笔记
      if (noteToClose) {
        if (saveChanges) {
          await updateNote(noteToClose); // 保存笔记更改
        }
      }
      openNotes.value = openNotes.value.filter(n => n.id !== noteId); // 从打开笔记列表中移除笔记
      console.log('Closed note with ID:', noteId);
      } catch (error) {
      console.error('Failed to close note:', error);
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
      const db = await getDB();
      return await db.get('notes', id); // 从数据库中获取笔记
      } catch (error) {
      console.error('Failed to get note by ID:', error);
      throw error;
      }
      }

      /**
      * 构建笔记树
      * @param {Array} notes - 笔记数组
      * @returns {Array} 根笔记数组
      */
      function buildNoteTree(notes) {
      // 创建一个Map来存储笔记及其子笔记
      const noteMap = new Map();
      // 创建一个数组来存储根笔记
      const rootNotes = [];

      // 遍历所有笔记，将它们存储在noteMap中，并初始化它们的children属性
      for (const note of notes) {
      noteMap.set(note.id, { ...note, children: [] });
      }

      // 再次遍历noteMap中的笔记，将它们添加到它们的父笔记的children数组中
      for (const note of noteMap.values()) {
      // 如果笔记没有parent_id，则它是根笔记，将其添加到rootNotes数组中
      if (note.parent_id === null) {
        rootNotes.push(note);
      } else {
        // 否则，找到父笔记并将当前笔记添加到父笔记的children数组中
        const parent = noteMap.get(note.parent_id);
        if (parent) {
          parent.children.push(note);
        }
      }
      }

      // 返回根笔记数组
      return rootNotes;
      }

      /**
      * 设置激活标签
      * @param {string} tabId - 标签ID
      */
      function setActiveTab(tabId) {
      activeTab.value = tabId;
      }

      // 返回所有方法和状态变量，以便在组件中使用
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
      };
      });
