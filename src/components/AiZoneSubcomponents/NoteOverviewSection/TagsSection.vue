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
import { ref } from 'vue'
import { useTagStore } from '@/store/tagStore'
import { ElMessage } from 'element-plus'

const props = defineProps({
  currentNoteId: {
    type: String,
    required: true
  },
  noteTags: {
    type: Array,
    required: true
  },
  currentNote: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['fetchNoteDetails'])

const tagStore = useTagStore()

const inputValue = ref('')
const InputRef = ref(null)
const suggestedTags = ref([])
const isGeneratingSuggestedTags = ref(false)

async function removeTag(tagId) {
  await tagStore.removeTagFromNote(props.currentNoteId, tagId)
  emit('fetchNoteDetails')
}

async function handleInputConfirm() {
  if (inputValue.value) {
    let tag = tagStore.tags.find(t => t.name === inputValue.value)
    if (!tag) {
      tag = await tagStore.addTag({ name: inputValue.value })
    }
    await tagStore.addTagToNote(props.currentNoteId, tag.id)
    emit('fetchNoteDetails')
  }
  inputValue.value = ''
}

async function generateSuggestedTags() {
  if (!props.currentNote) return

  isGeneratingSuggestedTags.value = true
  try {
    const generatedTags = await tagStore.generateSuggestedTags(props.currentNote.content, props.noteTags)
    suggestedTags.value = generatedTags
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
  await tagStore.addTagToNote(props.currentNoteId, tag.id)
  suggestedTags.value = suggestedTags.value.filter(t => t !== tagName)
  emit('fetchNoteDetails')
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
