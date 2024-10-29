<template>
  <div class="section-card tags-section" :class="{ 'editing': isEditing }">
    <template v-if="!isEditing">
      <div class="section-header">
        <div class="section-title-wrapper">
          <tag-one theme="outline" size="18" />
          <h3 class="section-title">标签</h3>
        </div>
        <div class="header-actions">
          <el-button 
            class="generate-btn" 
            @click="generateAndSyncTags" 
            :loading="isGenerating"
            size="small"
          >
            {{ isGenerating ? '生成中...' : '生成' }}
          </el-button>
          <el-button
            class="edit-btn"
            @click="$emit('startEditing')"
            size="small"
          >
            <more-one theme="outline" size="18" />
          </el-button>
        </div>
      </div>
      <div class="tags">
        <template v-if="showEmptyContentMessage">
          <div class="empty-content-message">当前笔记内容为空</div>
        </template>
        <template v-else>
          <el-tag
            v-for="tag in noteTags"
            :key="tag.id"
            size="small"
          >
            {{ tag.name }}
          </el-tag>
        </template>
      </div>
    </template>
    
    <template v-else>
      <div class="editing-container">
        <div class="tags-columns">
          <div class="current-tags">
            <div class="tags-header">
              <div class="header-left">
                <el-button class="finish-editing-btn" @click="$emit('finishEditing')" size="small">
                  <left theme="outline" size="18" />
                </el-button>
                <h4>当前标签</h4>
              </div>
            </div>
            <div class="tags-content">
              <el-tag
                v-for="tag in noteTags"
                :key="tag.id"
                closable
                @close="removeTag(tag.id)"
              >
                {{ tag.name }}
              </el-tag>
              <el-tag
                class="new-tag"
                @click="showInput"
                effect="plain"
              >
                + 新标签
              </el-tag>
              <el-input
                v-if="inputVisible"
                v-model="inputValue"
                class="tag-input"
                size="small"
                @keyup.enter="handleInputConfirm"
                @blur="handleInputConfirm"
                ref="saveTagInput"
              />
            </div>
          </div>
          
          <div class="suggested-tags">
            <div class="tags-header">
              <div class="header-left">
                <h4>建议标签</h4>
              </div>
              <div class="tags-actions">
                <el-tag
                  @click="generateSuggestedTags"
                  :loading="isGeneratingSuggestedTags"
                  type="success"
                  effect="plain"
                  class="generate-tag"
                >
                  {{ isGeneratingSuggestedTags ? '生成中...' : '生成建议标签' }}
                </el-tag>
              </div>
            </div>
            <div class="tags-content">
              <el-tag
                v-for="tag in suggestedTags"
                :key="tag"
                @click="addSuggestedTag(tag)"
                type="info"
                effect="plain"
                class="suggested-tag"
              >
                {{ tag }}
              </el-tag>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import { TagOne, Left, MoreOne } from '@icon-park/vue-next'

import { useTagStore } from '@/store/tagStore'
import { useNoteStore } from '@/store/noteStore'

const props = defineProps({
  isEditing: Boolean
})

const emit = defineEmits(['startEditing', 'finishEditing'])

const tagStore = useTagStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])
const currentNoteContent = computed(() => {
  if (!currentNoteId.value) return null;
  return noteStore.noteContents[currentNoteId.value] || null;
})

const inputValue = ref('')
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
    //console.log("onMounted: noteTags.value", noteTags.value);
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
    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
  }
  inputVisible.value = false
  inputValue.value = ''
}

function extractAllTextContent(node) {
  let textContent = '';

  if (Array.isArray(node)) {
    node.forEach(item => {
      textContent += extractAllTextContent(item);
    });
  } else if (typeof node === 'object' && node !== null) {
    if (node.type === 'text' && node.text) {
      textContent += node.text + ' ';
    } else if (node.content) {
      textContent += extractAllTextContent(node.content);
    }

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

const inputVisible = ref(false)
const saveTagInput = ref(null)

function showInput() {
  inputVisible.value = true
  nextTick(() => {
    saveTagInput.value.focus()
  })
}

const isGenerating = ref(false)
const showEmptyContentMessage = ref(false)

async function generateAndSyncTags() {
  const extractedText = extractAllTextContent(currentNoteContent.value)
  
  if (!extractedText.trim()) {
    showEmptyContentMessage.value = true
    return
  }

  showEmptyContentMessage.value = false
  isGenerating.value = true

  try {
    const existingTags = Array.isArray(noteTags.value) ? noteTags.value : []
    const generatedTags = await tagStore.generateSuggestedTags(currentNoteId.value, extractedText, existingTags)
    
    // 为每个生成的标签创建数据库记录并关联到笔记
    for (const tagName of generatedTags) {
      let tag = tagStore.tags.find(t => t.name === tagName)
      if (!tag) {
        tag = await tagStore.addTag({ name: tagName })
      }
      await tagStore.addTagToNote(currentNoteId.value, tag.id)
    }

    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
    ElMessage.success('标签已生成并关联到笔记')
  } catch (error) {
    console.error('生成和关联标签失败:', error)
    ElMessage.error('生成和关联标签失败')
  } finally {
    isGenerating.value = false
  }
}
</script>

<style scoped>
.section-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;
 
  background-color: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light);
  font-size: var(--font-size-xxsmall);
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
}

.section-card.editing {
  border: none;
  padding-left: 8px;
  padding-right: 8px;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.section-title-wrapper {
  display: flex;
  align-items: center;
  cursor: pointer;
}

.section-title {
  font-size: 16px;
  font-weight: bold;
  color: var(--el-text-color-primary);
  margin: 0 0 0 8px;
}

.generate-btn {
  font-size: 12px;
  padding: 6px 10px;
}

.tags {
  flex-grow: 1;
  overflow-y: auto;
  margin-bottom: 10px;
}

.editing-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.tags-columns {
  display: flex;
  gap: 16px;
  height: 100%;
  min-width: 800px;
  overflow-x: auto;
  overflow-y: hidden;
  position: relative;
}

.tags-columns::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 160px;
  background-color: var(--gray-3);
  opacity: 0.8;
  border-radius: 4px;
}

.current-tags,
.suggested-tags {
  flex: 1;
  min-width: 250px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tags-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tags-header h4 {
  font-size: 14px;
  color: var(--el-text-color-primary);
  margin: 0;
  line-height: 1.2;
}

.tags-content {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  background-color: var(--el-fill-color-blank);
  border-radius: 4px;
}

.tags-actions {
  display: flex;
  gap: 8px;
}

.tag-input {
  margin-top: 10px;
}

.suggested-tag-list {
  margin-top: 10px;
}

.section-actions {
  margin-bottom: 10px;
}

.finish-editing-btn {
  padding: 6px;
  border: none;
  background-color: transparent;
  color: var(--el-color-primary);
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.new-tag {
  cursor: pointer;
  height: 24px;
  line-height: 22px;
  padding-top: 0;
  padding-bottom: 0;
  margin-left: 5px;
  background-color: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
}

.new-tag:hover {
  background-color: var(--el-color-primary-light-7);
}

.el-tag {
  margin-right: 5px;
  margin-bottom: 5px;
}

.suggested-tag {
  cursor: pointer;
  margin-right: 5px;
  margin-bottom: 5px;
  background-color: var(--el-color-info-light-9);
  border-color: var(--el-color-info-light-5);
  color: var(--el-color-info);
}

.suggested-tag:hover {
  background-color: var(--el-color-info-light-7);
}

.generate-tag {
  cursor: pointer;
  background-color: var(--el-color-success-light-9);
  border-color: var(--el-color-success-light-5);
  color: var(--el-color-success);
}

.generate-tag:hover {
  background-color: var(--el-color-success-light-7);
}

.empty-content-message {
  color: var(--el-text-color-secondary);
  text-align: center;
  padding: 20px 0;
}
</style>
