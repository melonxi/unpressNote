import { defineStore } from 'pinia'
import Dexie, { type Table } from 'dexie'
import { ref, computed } from 'vue'
import { useAIStore } from './aiChatStore'
import { ElMessage } from 'element-plus'

// Define tags database
interface TagInput {
  name: string
}

export interface TagRecord extends TagInput {
  id: number
}

interface NoteTagRecord {
  id?: number
  noteId: string
  tagId: number
}

interface TagsDatabase extends Dexie {
  tags: Table<TagRecord, number, TagInput>
  noteTags: Table<NoteTagRecord, number>
}

const db = new Dexie('TagsDB') as TagsDatabase
db.version(3).stores({
  tags: '++id, name',
  noteTags: '++id, [noteId+tagId], noteId, tagId'
})

export const useTagStore = defineStore('tags', () => {
  const tags = ref<TagRecord[]>([])

  async function fetchTags(): Promise<void> {
    try {
      tags.value = await db.tags.toArray();
    } catch (error) {
      console.error('Failed to fetch tags:', error);
      throw error;
    }
  }

  async function addTag(tag: TagInput): Promise<TagRecord> {
    try {
      const normalizedName = tag.name.toLowerCase().trim();
      
      const existingTag = await db.tags
        .where('name')
        .equalsIgnoreCase(normalizedName)
        .first();
      
      if (existingTag) {
        ElMessage.warning('标签已存在');
        return existingTag;
      }
      
      const id = await db.tags.add({
        ...tag,
        name: tag.name.trim()
      });
      const newTag: TagRecord = { ...tag, id }
      tags.value.push(newTag);
      return newTag;
    } catch (error) {
      console.error('Failed to add tag:', error);
      throw error;
    }
  }

  async function updateTag(tag: TagRecord): Promise<void> {
    try {
      await db.tags.put(tag);
      const index = tags.value.findIndex(t => t.id === tag.id);
      if (index !== -1) {
        tags.value[index] = tag;
      }
    } catch (error) {
      console.error('Failed to update tag:', error);
      throw error;
    }
  }

  async function deleteTag(tagId: number): Promise<void> {
    try {
      // 首先删除所有与该标签相关的笔记-标签关联
      await db.noteTags
        .where('tagId')
        .equals(tagId)
        .delete();

      // 然后删除标签本身
      await db.tags.delete(tagId);
      
      // 最后更新本地状态
      tags.value = tags.value.filter(t => t.id !== tagId);
    } catch (error) {
      console.error('Failed to delete tag:', error);
      throw error;
    }
  }

  async function addTagToNote(noteId: string, tagId: number): Promise<TagRecord[]> {
    try {
      // 检查是否已经存在该标签关联
      const existingNoteTag = await db.noteTags
        .where({ noteId, tagId })
        .first();
      
      if (existingNoteTag) {
        ElMessage.warning('该标签已添加到笔记中');
        return await getTagsForNote(noteId);
      }
      
      // 如果不存在才添加新关联
      await db.noteTags.add({ noteId, tagId });
      return await getTagsForNote(noteId);
    } catch (error) {
      console.error('Failed to add tag to note:', error);
      throw error;
    }
  }

  async function removeTagFromNote(noteId: string, tagId: number): Promise<TagRecord[]> {
    try {
      await db.noteTags.where({ noteId, tagId }).delete();
      return await getTagsForNote(noteId);
    } catch (error) {
      console.error('Failed to remove tag from note:', error);
      throw error;
    }
  }

  async function getTagsForNote(noteId: string): Promise<TagRecord[]> {
    try {
      const noteTags = await db.noteTags.where({ noteId }).toArray();
      const tagIds = noteTags.map(nt => nt.tagId);
      const filteredTags = tags.value.filter(tag => tagIds.includes(tag.id));
      return filteredTags;
    } catch (error) {
      console.error('Failed to get tags for note:', error);
      throw error;
    }
  }

  const aiStore = useAIStore()

  // 新增：用于存储每个笔记的建议标签
  const suggestedTagsMap = ref<Record<string, string[]>>({})

  // 新增：根据当前笔记 ID 获取建议标签的计算属性
  const currentSuggestedTags = computed(() => (noteId: string) => suggestedTagsMap.value[noteId] || [])

  async function generateSuggestedTags(
    noteId: string,
    extractedText: string,
    existingTags: TagRecord[],
  ): Promise<string[]> {
    try {
      const existingTagsString = existingTags.map(tag => tag.name).join(', ');
      const prompt = `根据以下笔记内容，生成5-10个相关的标签。标签应该高度总结概括信息，至少包含三级标签，比如对于一篇介绍模型训练技术的笔记，可以生成“人工智能”,“大模型”,“预训练技术”等标签。每个标签应该是一个单词或短语，用逗号分隔。请确保生成的标签与已存在的标签不重复。

笔记内容：
${extractedText}

已存在的标签（请勿重复生成这标签）：
${existingTagsString}

请生成新的、不重复的标签：`

      const { response } = await aiStore.singleTurnConversation(prompt)
      const suggestedTags = response.split(',').map((tag) => tag.trim())
      const filteredTags = suggestedTags.filter(tag => !existingTags.some(existingTag => existingTag.name.toLowerCase() === tag.toLowerCase()))
      
      // 将生成的建议标签存储到 suggestedTagsMap 中
      suggestedTagsMap.value[noteId] = filteredTags

      return filteredTags
    } catch (error) {
      console.error('Failed to generate suggested tags:', error)
      throw error
    }
  }

  async function getAllTags(): Promise<TagRecord[]> {
    try {
      return await db.tags.toArray()
    } catch (error) {
      console.error('Failed to get all tags:', error)
      throw error
    }
  }

  async function getAllNoteTags(): Promise<NoteTagRecord[]> {
    try {
      return await db.noteTags.toArray()
    } catch (error) {
      console.error('Failed to get all note-tag associations:', error)
      throw error
    }
  }

  // 新增：清除特定笔记的建议标签
  function clearSuggestedTags(noteId: string) {
    delete suggestedTagsMap.value[noteId]
  }

  async function batchDeleteTags(tagIds: number[]): Promise<void> {
    try {
      // 删除所有选中标签的笔记关联
      await db.noteTags
        .where('tagId')
        .anyOf(tagIds)
        .delete();

      // 删除选中的标签
      await db.tags
        .where('id')
        .anyOf(tagIds)
        .delete();
      
      // 更新本地状态
      tags.value = tags.value.filter(t => !tagIds.includes(t.id));
    } catch (error) {
      console.error('Failed to batch delete tags:', error);
      throw error;
    }
  }

  async function clearAllTagStore(): Promise<void> {
    try {
      // 清空所有笔记-标签关联
      await db.noteTags.clear();
      
      // 清空所有标签
      await db.tags.clear();
      
      // 清空本地状态
      tags.value = [];
      
      // 清空建议标签缓存
      suggestedTagsMap.value = {};
      
      ElMessage.success('标签数据已清空');
    } catch (error) {
      console.error('Failed to clear tags data:', error);
      throw error;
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
    getAllTags,
    getAllNoteTags,
    currentSuggestedTags,
    clearSuggestedTags,
    batchDeleteTags,
    clearAllTagStore,
  };
});
