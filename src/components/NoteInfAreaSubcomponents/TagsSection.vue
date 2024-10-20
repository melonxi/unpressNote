<template>
  <div class="section-card tags-section">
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
    <div class="section-actions">
      <el-input-number
        v-model="tagsToGenerate"
        :min="1"
        :max="10"
        size="small"
        style="width: 120px; margin-right: 10px;"
      ></el-input-number>
      <el-button @click="generateSuggestedTags" :loading="isGeneratingSuggestedTags" size="small">
        {{ isGeneratingSuggestedTags ? '生成中...' : '生成建议标签' }}
      </el-button>
      <el-button @click="addNewTag" size="small">添加标签</el-button>
    </div>
    <div v-if="suggestedTags.length > 0" class="generated-content">
      <h4>新生成的标签</h4>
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
      <div class="generated-actions">
        <el-button @click="retrySuggestedTags" size="small" type="info">重新生成</el-button>
        <el-button @click="discardSuggestedTags" size="small" type="warning">放弃候选标签</el-button>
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
const tagsToGenerate = ref(5)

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
      // 如果是文本节点直接添加文本内容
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

const retrySuggestedTags = () => {
  generateSuggestedTags()
}
const discardSuggestedTags = () => {
  suggestedTags.value = []
}
const addNewTag = () => {
  // Implement logic to add a new tag manually
}
</script>

<style scoped>
.section-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
  background-color: transparent;
  box-shadow: none;
  font-size: 12px; /* Add this line */
  height: 100%;
  display: flex;
  flex-direction: column;
}

.tags {
  flex-grow: 1;
  overflow-y: auto;
}

/* ... 其他样式保持不变 ... */
</style>
