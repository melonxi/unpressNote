import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref } from 'vue'

// Define tags database
const db = new Dexie('TagsDB')
db.version(1).stores({
  tags: '++id, name'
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

  return {
    tags,
    fetchTags,
    addTag,
    updateTag,
    deleteTag,
  };
});
