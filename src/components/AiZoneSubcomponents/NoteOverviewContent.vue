<template>
  <div class="note-overview-content" v-if="currentNote">
    <div class="subtle-header">
      <h2>Note Overview</h2>
    </div>
    <div class="note-details">
      <div class="section tags-section">
        <div class="tags">
          <el-input
            ref="InputRef"
            v-model="inputValue"
            class="tag-input"
            size="small"
            placeholder="Add new tag"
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
      </div>

      <div class="section overview-section">
        <div class="overview-container">
          <el-input
            v-if="isEditing"
            v-model="editableSummary"
            type="textarea"
            :rows="4"
            placeholder="Note overview"
          />
          <div v-else-if="isGenerating" class="generating-summary">
            <Text :text="generatingOverview" />
          </div>
          <div v-else class="summary-display">{{ editableSummary || 'No overview available' }}</div>
        </div>
        <div class="overview-actions">
          <el-button v-if="isEditing" @click="saveSummary" type="primary">Save</el-button>
          <el-button v-if="isEditing" @click="cancelEditing">Cancel</el-button>
          <el-button v-else @click="startEditing">Edit</el-button>
          <el-button class="generate-btn" @click="generateOverview" :loading="isGenerating">
            {{ isGenerating ? 'Generating...' : 'Generate Overview' }}
          </el-button>
          <el-button v-if="isGenerating" @click="stopGeneration" type="warning">Stop</el-button>
        </div>
      </div>

      <div class="section related-chats-section">
        <ul class="related-chats-list">
          <li v-for="chat in relatedChats" :key="chat.id">{{ chat.title }}</li>
        </ul>
      </div>
    </div>
  </div>
  <div v-else class="empty-state">
    <p>No note selected</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, nextTick, onBeforeMount } from 'vue'
import { useRoute } from 'vue-router'
import { useNoteStore } from '@/store/noteStore'
import { useTagStore } from '@/store/tagStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useAIStore } from '@/store/aiChatStore'
import { ElInput, ElTag, ElButton, ElMessage } from 'element-plus'
import Text from './Text.vue'

const route = useRoute()
const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const noteOverviewStore = useNoteOverviewStore()
const aiStore = useAIStore()

const currentNoteId = computed(() => noteOverviewStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const noteTags = ref([])
const noteOverview = ref(null)
const relatedChats = ref([])

const inputValue = ref('')
const InputRef = ref(null)

const editableSummary = ref('')
const isEditing = ref(false)

const generatingOverview = ref('')
const isGenerating = ref(false)
const isInterrupted = ref(false)

onBeforeMount(async () => {
  await tagStore.fetchTags()
})

async function fetchNoteDetails() {
  if (currentNoteId.value) {
    await tagStore.fetchTags()
    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
    noteOverview.value = await noteOverviewStore.getNoteOverview(currentNoteId.value)
    editableSummary.value = noteOverview.value ? noteOverview.value.summary : ''
    relatedChats.value = docChatStore.docChats.filter(chat => chat.noteId === currentNoteId.value)
  }
}

onMounted(() => {
  fetchNoteDetails()
})

watch(currentNoteId, () => {
  fetchNoteDetails()
})

async function removeTag(tagId) {
  await tagStore.removeTagFromNote(currentNoteId.value, tagId)
  await fetchNoteDetails()
}

async function handleInputConfirm() {
  if (inputValue.value) {
    let tag = tagStore.tags.find(t => t.name === inputValue.value)
    if (!tag) {
      tag = await tagStore.addTag({ name: inputValue.value })
    }
    await tagStore.addTagToNote(currentNoteId.value, tag.id)
    await fetchNoteDetails()
  }
  inputValue.value = '' // 清空输入框，而不是隐藏它
}

async function generateOverview() {
  if (!currentNote.value) return

  generatingOverview.value = ''
  isGenerating.value = true
  isInterrupted.value = false

  const noteContent = currentNote.value.content
  const prompt = `请总结以下笔记内容，生成一个100字左右的简洁的概述：\n\n${noteContent}`

  try {
    const { response, isComplete } = await aiStore.singleTurnConversation(
      prompt,
      async (chunk) => {
        generatingOverview.value += chunk
        await nextTick()
      }
    )
    
    if (isComplete && !isInterrupted.value) {
      await noteOverviewStore.addOrUpdateNoteOverview(currentNoteId.value, response)
      editableSummary.value = response
      ElMessage.success('概述生成成功')
    } else if (isInterrupted.value) {
      ElMessage.warning('概述生成被中断')
    } else {
      ElMessage.warning('概述生成不完整，请重试')
    }
  } catch (error) {
    console.error('生成概述失败:', error)
    ElMessage.error('生成概述失败')
  } finally {
    isGenerating.value = false
  }
}

function stopGeneration() {
  isInterrupted.value = true
  aiStore.stopGeneration()
}

function startEditing() {
  isEditing.value = true
}

function cancelEditing() {
  isEditing.value = false
  editableSummary.value = noteOverview.value ? noteOverview.value.summary : ''
}

async function saveSummary() {
  try {
    await noteOverviewStore.addOrUpdateNoteOverview(currentNoteId.value, editableSummary.value)
    isEditing.value = false
    ElMessage.success('Summary saved successfully')
    await fetchNoteDetails()
  } catch (error) {
    console.error('Failed to save summary:', error)
    ElMessage.error('Failed to save summary')
  }
}
</script>

<style scoped>
.note-overview-content {
  padding: 20px;
  height: 100%;
  display: flex;
  flex-direction: column;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
}

.subtle-header {
  margin-bottom: 16px;
  padding-bottom: 8px;
  border-bottom: 1px solid #e0e0e0;
}

.subtle-header h2 {
  font-size: 1.2em;
  font-weight: 500;
  color: #666;
  margin: 0;
}

.note-details {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.section {
  background-color: #fff;
  border-radius: 3px;
  box-shadow: rgba(15, 15, 15, 0.1) 0px 0px 0px 1px, rgba(15, 15, 15, 0.1) 0px 2px 4px;
  padding: 16px;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: flex-start;
}

.tag-input {
  width: 120px;
  margin-bottom: 8px;
}

.tag-input :deep(.el-input__wrapper) {
  padding: 0 11px;
  height: 32px;
  line-height: 30px;
}

.el-tag {
  height: 32px;
  line-height: 30px;
  margin-bottom: 8px;
}

.overview-container {
  margin-bottom: 12px;
  font-size: 14px;
  color: #37352f;
  line-height: 1.5;
}

.summary-display {
  min-height: 80px;
  padding: 8px 12px;
  background-color: #f5f5f5;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
}

.generate-btn {
  width: 100%;
  margin-top: 8px;
}

.related-chats-list {
  list-style-type: none;
  padding: 0;
  margin: 0;
}

.related-chats-list li {
  padding: 8px 0;
  border-bottom: 1px solid #eee;
  font-size: 14px;
  color: #37352f;
}

.related-chats-list li:last-child {
  border-bottom: none;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  font-size: 16px;
  color: #999;
}

.overview-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

.overview-actions .el-button {
  flex: 1;
  margin-right: 8px;
}

.overview-actions .el-button:last-child {
  margin-right: 0;
}

.generating-summary {
  min-height: 80px;
  padding: 8px 12px;
  background-color: #f5f5f5;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  overflow-y: auto;
  max-height: 200px;
}
</style>
