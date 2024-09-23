import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref } from 'vue'

// 定义笔记数据库
const db = new Dexie('NotesDB')
db.version(1).stores({
  notes: '++id, title, content, created_at, updated_at, parent_id',
  tags: '++id, name'
})

// 定义设置数据库
const settingsDB = new Dexie('SettingsDB')
settingsDB.version(1).stores({
  settings: 'key'
})

function sanitizeNote(note) {
  return {
    id: note.id,
    title: note.title || '',
    content: note.content || '',
    created_at: note.created_at || new Date().toISOString(),
    updated_at: note.updated_at || new Date().toISOString(),
    parent_id: note.parent_id === undefined ? 0 : note.parent_id,
  };
}

export const useNoteStore = defineStore('notes', () => {
  const notes = ref([]);
  const tags = ref([]);
  const openNotes = ref([]);
  const activeTab = ref(null);

  async function fetchNotes() {
    try {
      notes.value = await db.notes.toArray();
      console.log('获取到的笔记:', notes.value);
    } catch (error) {
      console.error('获取笔记失败:', error);
      throw error;
    }
  }

  async function fetchTags() {
    try {
      tags.value = await db.tags.toArray();
      console.log('获取到的标签:', tags.value);
    } catch (error) {
      console.error('获取标签失败:', error);
      throw error;
    }
  }

  async function addNote(note, parentId = 0) {
    try {
      const sanitizedNote = sanitizeNote({ ...note, parent_id: parentId });
      delete sanitizedNote.id;
      const id = await db.notes.add(sanitizedNote);
      sanitizedNote.id = id;
      notes.value.push(sanitizedNote);
      console.log('添加的笔记:', sanitizedNote);
      return sanitizedNote;
    } catch (error) {
      console.error('添加笔记失败:', error);
      throw error;
    }
  }

  async function updateNote(note) {
    try {
      const sanitizedNote = sanitizeNote(note);
      await db.notes.put(sanitizedNote);

      const index = notes.value.findIndex(n => n.id === sanitizedNote.id);
      if (index !== -1) {
        notes.value[index] = sanitizedNote;
      } else {
        console.warn('在笔记数组中未找到笔记:', sanitizedNote.id);
      }

      const openIndex = openNotes.value.findIndex(n => n.id === sanitizedNote.id);
      if (openIndex !== -1) {
        openNotes.value[openIndex] = sanitizedNote;
      } else {
        console.warn('在打开笔记数组中未找到笔记:', sanitizedNote.id);
      }

      console.log('更新的笔记:', sanitizedNote);
    } catch (error) {
      console.error('更新笔记失败:', error);
      throw error;
    }
  }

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
        const childNotes = await db.notes.where('parent_id').equals(noteId).toArray();
        for (const child of childNotes) {
          await db.notes.update(child.id, { parent_id: noteToDelete.parent_id });
        }
      }

      await db.notes.delete(noteId);
      await fetchNotes();
      openNotes.value = openNotes.value.filter(note => !deletedNoteIds.includes(note.id));

      if (deletedNoteIds.includes(parseInt(activeTab.value))) {
        if (openNotes.value.length > 0) {
          const nextNote = openNotes.value[0];
          setActiveTab(nextNote.id.toString());
        } else {
          setActiveTab(null);
        }
      }

      console.log(`删除操作完成。类型: ${deleteChildren ? '级联删除' : '单笔记删除'}。主笔记ID: ${noteId}。总计删除笔记数: ${deletedCount}`);
    } catch (error) {
      console.error(`删除笔记失败。笔记ID: ${noteId}，删除类型: ${deleteChildren ? '级联删除' : '单笔记删除'}`, error);
      throw error;
    }
  }

  function openNote(note) {
    if (!openNotes.value.some(n => n.id === note.id)) {
      openNotes.value.push(sanitizeNote(note));
      console.log('打开的笔记:', note);
    }
  }

  async function closeNote(noteId, saveChanges = true) {
    try {
      const noteToCloseIndex = openNotes.value.findIndex(n => n.id === noteId);
      if (noteToCloseIndex === -1) {
        console.warn('要关闭的笔记不在打开列表中:', noteId);
        return;
      }

      const noteToClose = openNotes.value[noteToCloseIndex];
      if (saveChanges) {
        const latestNote = await db.notes.get(noteId);
        if (latestNote) {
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

  async function getNoteById(id) {
    try {
      return await db.notes.get(id);
    } catch (error) {
      console.error('根据ID获取笔记失败:', error);
      throw error;
    }
  }

  function buildNoteTree(notes) {
    const noteMap = new Map();
    const rootNotes = [];

    for (const note of notes) {
      noteMap.set(note.id, { ...note, children: [] });
    }

    for (const note of noteMap.values()) {
      if (note.parent_id === 0) {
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

  function setActiveTab(tabId) {
    activeTab.value = tabId;
  }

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

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref({})

  async function fetchSettings() {
    try {
      const allSettings = await settingsDB.settings.toArray()
      settings.value = Object.fromEntries(allSettings.map(s => [s.key, s.value]))
      console.log('获取到的设置:', settings.value)
    } catch (error) {
      console.error('获取设置失败:', error)
      throw error
    }
  }

  async function updateSetting(key, value) {
    try {
      await settingsDB.settings.put({ key, value })
      settings.value[key] = value
      console.log('更新的设置:', key, value)
    } catch (error) {
      console.error('更新设置失败:', error)
      throw error
    }
  }

  return {
    settings,
    fetchSettings,
    updateSetting
  }
})