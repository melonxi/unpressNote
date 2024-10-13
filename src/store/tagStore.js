import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref, computed } from 'vue'
import { useAIStore } from './aiChatStore'

// Define tags database
const db = new Dexie('TagsDB')
db.version(3).stores({
  tags: '++id, name',
  noteTags: '++id, [noteId+tagId], noteId, tagId'
})

export const useTagStore = defineStore('tags', () => {
  const tags = ref([]);

  async function fetchTags() {
    try {
      tags.value = await db.tags.toArray();
      console.log('Retrieved tags:', tags.value);
    } catch (error) {
      console.error('Failed to fetch tags:', error);
      throw error;
    }
  }

  async function addTag(tag) {
    try {
      const id = await db.tags.add(tag);
      const newTag = { ...tag, id };
      tags.value.push(newTag);
      console.log('Added tag:', newTag);
      return newTag;
    } catch (error) {
      console.error('Failed to add tag:', error);
      throw error;
    }
  }

  async function updateTag(tag) {
    try {
      await db.tags.put(tag);
      const index = tags.value.findIndex(t => t.id === tag.id);
      if (index !== -1) {
        tags.value[index] = tag;
      }
      console.log('Updated tag:', tag);
    } catch (error) {
      console.error('Failed to update tag:', error);
      throw error;
    }
  }

  async function deleteTag(tagId) {
    try {
      await db.tags.delete(tagId);
      tags.value = tags.value.filter(t => t.id !== tagId);
      console.log('Deleted tag:', tagId);
    } catch (error) {
      console.error('Failed to delete tag:', error);
      throw error;
    }
  }

  async function addTagToNote(noteId, tagId) {
    try {
      // 检查标签是否已经与笔记关联
      const existingNoteTag = await db.noteTags.where({ noteId, tagId }).first();
      if (!existingNoteTag) {
        await db.noteTags.add({ noteId, tagId });
        console.log('Added tag to note:', { noteId, tagId });
      } else {
        console.log('Tag already associated with note:', { noteId, tagId });
      }
      // 返回更新后的标签列表
      return await getTagsForNote(noteId);
    } catch (error) {
      console.error('Failed to add tag to note:', error);
      throw error;
    }
  }

  async function removeTagFromNote(noteId, tagId) {
    try {
      await db.noteTags.where({ noteId, tagId }).delete();
      console.log('Removed tag from note:', { noteId, tagId });
      // 返回更新后的标签列表
      return await getTagsForNote(noteId);
    } catch (error) {
      console.error('Failed to remove tag from note:', error);
      throw error;
    }
  }

  async function getTagsForNote(noteId) {
    try {
      const noteTags = await db.noteTags.where({ noteId }).toArray();
      console.log('noteTags for noteId', noteId, ':', noteTags);
      const tagIds = noteTags.map(nt => nt.tagId);
      console.log('tagIds:', tagIds);
      const filteredTags = tags.value.filter(tag => tagIds.includes(tag.id));
      console.log('filtered tags:', filteredTags);
      return filteredTags;
    } catch (error) {
      console.error('Failed to get tags for note:', error);
      throw error;
    }
  }

  const aiStore = useAIStore()

  // 新增：用于存储每个笔记的建议标签
  const suggestedTagsMap = ref({})

  // 新增：根据当前笔记 ID 获取建议标签的计算属性
  const currentSuggestedTags = computed(() => (noteId) => suggestedTagsMap.value[noteId] || [])

  async function generateSuggestedTags(noteId, noteContent, existingTags) {
    try {
      const existingTagsString = existingTags.map(tag => tag.name).join(', ');
      const prompt = `根据以下笔记内容，生成5-10个相关的标签。每个标签应该是一个单词或短语，用逗号分隔。请确保生成的标签与已存在的标签不重复。

笔记内容：
${noteContent}

已存在的标签（请勿重复生成这些标签）：
${existingTagsString}

请生成新的、不重复的标签：`

      const { response } = await aiStore.singleTurnConversation(prompt)
      const suggestedTags = response.split(',').map(tag => tag.trim())
      const filteredTags = suggestedTags.filter(tag => !existingTags.some(existingTag => existingTag.name.toLowerCase() === tag.toLowerCase()))
      
      // 将生成的建议标签存储到 suggestedTagsMap 中
      suggestedTagsMap.value[noteId] = filteredTags

      return filteredTags
    } catch (error) {
      console.error('Failed to generate suggested tags:', error)
      throw error
    }
  }

  async function getAllTags() {
    try {
      return await db.tags.toArray()
    } catch (error) {
      console.error('Failed to get all tags:', error)
      throw error
    }
  }

  async function getAllNoteTags() {
    try {
      return await db.noteTags.toArray()
    } catch (error) {
      console.error('Failed to get all note-tag associations:', error)
      throw error
    }
  }

  // 新增：清除特定笔记的建议标签
  function clearSuggestedTags(noteId) {
    delete suggestedTagsMap.value[noteId]
  }

  return {
    tags,
    fetchTags,
    addTag,
    updateTag,
    deleteTag,
    addTagToNote,
    removeTagFromNote,
    getTagsForNote,
    generateSuggestedTags,
    getAllTags,
    getAllNoteTags,
    currentSuggestedTags,
    clearSuggestedTags,
  };
});
