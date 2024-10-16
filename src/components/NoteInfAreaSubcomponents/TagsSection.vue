<template>
  <div class="card tags-section">
    <h3>标签</h3>
    <div class="tags">
      <el-input
        ref="InputRef"
        v-model="inputValue"
        class="tag-input"
        size="small"
        placeholder="添加新标签"
        @keyup.enter="handleInputConfirm"
        @blur="handleInputConfirm"
      />
      <el-tag
        v-for="tag in noteTags"
        :key="tag.id"
        closable
        @close="removeTag(tag.id)"
      >
        {{ tag.name }}
      </el-tag>
    </div>
    <div class="suggested-tags">
      <h4>建议标签</h4>
      <el-button @click="generateSuggestedTags" :loading="isGeneratingSuggestedTags">
        {{ isGeneratingSuggestedTags ? '生成中...' : '生成建议标签' }}
      </el-button>
      <div class="suggested-tag-list">
        <el-tag
          v-for="tag in suggestedTags"
          :key="tag"
          @click="addSuggestedTag(tag)"
          style="cursor: pointer; margin-right: 5px; margin-bottom: 5px;"
        >
          {{ tag }}
        </el-tag>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { ElMessage } from 'element-plus'

import { useTagStore } from '@/store/tagStore'
import { useNoteStore } from '@/store/noteStore'

const tagStore = useTagStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])
const currentNoteContent = computed(() => noteStore.noteContents[currentNoteId.value])

const inputValue = ref('')
const InputRef = ref(null)
const suggestedTags = ref([])
const isGeneratingSuggestedTags = ref(false)
const noteTags = ref([])

const currentTags = computed(() => {
  console.log('Computing currentTags for noteId:', currentNoteId.value);
  const tags = tagStore.getTagsForNote(currentNoteId.value);
  console.log('currentTags:', tags);
  return tags;
})

watch(currentNoteId, async (newNoteId, oldNoteId) => {
  if (newNoteId) {
    noteTags.value = await tagStore.getTagsForNote(newNoteId)
    suggestedTags.value = await tagStore.currentSuggestedTags(newNoteId)
  }
}, { immediate: true })

onMounted(async () => {
  if (currentNoteId.value) {
    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value);
    console.log("onMounted: noteTags.value", noteTags.value);
  }
})

async function removeTag(tagId) {
  await tagStore.removeTagFromNote(currentNoteId.value, tagId)
  noteTags.value = noteTags.value.filter(tag => tag.id !== tagId)
}

async function handleInputConfirm() {
  if (inputValue.value) {
    let tag = tagStore.tags.find(t => t.name === inputValue.value)
    if (!tag) {
      tag = await tagStore.addTag({ name: inputValue.value })
    }
    await tagStore.addTagToNote(currentNoteId.value, tag.id)
  }
  noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
  inputValue.value = ''
}

/**
 * 从 Tiptap JSON 结构中递归提取所有文本内容
 * @param {Object|Array} node - Tiptap JSON 结构或节点数组
 * @returns {string} 提取的文本内容
 */
function extractAllTextContent(node) {
  let textContent = '';

  if (Array.isArray(node)) {
    // 如果是数组，递归处理每个元素
    node.forEach(item => {
      textContent += extractAllTextContent(item);
    });
  } else if (typeof node === 'object' && node !== null) {
    if (node.type === 'text' && node.text) {
      // 如果是文本节点，直接添加文本内容
      textContent += node.text + ' ';
    } else if (node.content) {
      // 如果有子内容，递归处理
      textContent += extractAllTextContent(node.content);
    }

    // 对于标题，我们可以添加额外的换行
    if (node.type === 'heading') {
      textContent += '\n';
    }
  }

  return textContent.trim();
}

async function generateSuggestedTags() {
  if (!currentNote.value) return

  isGeneratingSuggestedTags.value = true
  try {
    const noteContent = currentNoteContent.value
    console.log('原始笔记内容:', noteContent)

    const extractedText = extractAllTextContent(noteContent)
    console.log('提取的文本内容:', extractedText)

    const existingTags = Array.isArray(noteTags.value) ? noteTags.value : [];
    const newSuggestedTags = await tagStore.generateSuggestedTags(currentNoteId.value, extractedText, existingTags)
    console.log('生成的建议标签:', newSuggestedTags)

    suggestedTags.value = newSuggestedTags
    ElMessage.success('标签生成成功')
  } catch (error) {
    console.error('生成标签失败:', error)
    ElMessage.error('生成标签失败')
  } finally {
    isGeneratingSuggestedTags.value = false
  }
}

async function addSuggestedTag(tagName) {
  let tag = tagStore.tags.find(t => t.name === tagName)
  if (!tag) {
    tag = await tagStore.addTag({ name: tagName })
  }
  await tagStore.addTagToNote(currentNoteId.value, tag.id)
  
  noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
  
  suggestedTags.value = suggestedTags.value.filter(t => t !== tagName)
}
</script>

<style scoped>
.tags-section {
  padding-top: 12px;
  padding-bottom: 12px;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.tag-input {
  width: 120px;
}

.suggested-tags {
  margin-top: 15px;
}

.suggested-tag-list {
  margin-top: 10px;
}

/* 添加卡片样式，如果需要的话 */
.card {
  background-color: #fff;
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.24);
  padding: 16px;
  transition: all 0.3s cubic-bezier(.25,.8,.25,1);
}

.card:hover {
  box-shadow: 0 14px 28px rgba(0,0,0,0.25), 0 10px 10px rgba(0,0,0,0.22);
}

.card h3 {
  margin-top: 0;
  margin-bottom: 12px;
  font-size: 1.2em;
  color: #333;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
