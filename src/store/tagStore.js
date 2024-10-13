import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref } from 'vue'
import { useAIStore } from './aiChatStore'

// Define tags database
const db = new Dexie('TagsDB')
db.version(2).stores({
  tags: '++id, name',
  noteTags: '++id, noteId, tagId'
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
      await db.noteTags.add({ noteId, tagId });
      console.log('Added tag to note:', { noteId, tagId });
    } catch (error) {
      console.error('Failed to add tag to note:', error);
      throw error;
    }
  }

  async function removeTagFromNote(noteId, tagId) {
    try {
      await db.noteTags.where({ noteId, tagId }).delete();
      console.log('Removed tag from note:', { noteId, tagId });
    } catch (error) {
      console.error('Failed to remove tag from note:', error);
      throw error;
    }
  }

  async function getTagsForNote(noteId) {
    try {
      const noteTags = await db.noteTags.where({ noteId }).toArray();
      const tagIds = noteTags.map(nt => nt.tagId);
      return tags.value.filter(tag => tagIds.includes(tag.id));
    } catch (error) {
      console.error('Failed to get tags for note:', error);
      throw error;
    }
  }

  const aiStore = useAIStore()

  async function generateSuggestedTags(noteContent, existingTags) {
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
      return suggestedTags.filter(tag => !existingTags.some(existingTag => existingTag.name.toLowerCase() === tag.toLowerCase()))
    } catch (error) {
      console.error('Failed to generate suggested tags:', error)
      throw error
    }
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
  };
});
