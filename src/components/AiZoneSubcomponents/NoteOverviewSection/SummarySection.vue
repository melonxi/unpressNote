<template>
  <div class="card overview-section">
    <h3>{{ currentNote.title }}</h3>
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
      <el-button v-if="isEditing" @click="saveSummary" type="primary" size="small">保存</el-button>
      <el-button v-if="isEditing" @click="cancelEditing" size="small">取消</el-button>
      <el-button v-else @click="startEditing" size="small" class="edit-button">编辑</el-button>
      <el-button class="generate-btn" @click="generateOverview" :loading="isGenerating" size="small">
        {{ isGenerating ? '生成中...' : '生成总结' }}
      </el-button>
      <el-button v-if="isGenerating" @click="stopGeneration" type="warning" size="small">停止</el-button>
    </div>
  </div>
</template>

<script setup>
import { ref, nextTick, watch } from 'vue'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useAIStore } from '@/store/aiChatStore'
import { ElMessage, ElButton, ElInput } from 'element-plus'
import Text from '../Text.vue'

const props = defineProps({
  currentNoteId: {
    type: String,
    required: true
  },
  currentNote: {
    type: Object,
    required: true
  },
  noteOverview: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['fetchNoteDetails'])

const noteOverviewStore = useNoteOverviewStore()
const aiStore = useAIStore()

const editableSummary = ref('')
const isEditing = ref(false)
const generatingOverview = ref('')
const isGenerating = ref(false)
const isInterrupted = ref(false)

// 使用 watch 来监听 props.noteOverview 的变化
watch(() => props.noteOverview, (newOverview) => {
  if (newOverview && newOverview.summary) {
    editableSummary.value = newOverview.summary
  } else {
    editableSummary.value = ''
  }
}, { immediate: true })

function startEditing() {
  isEditing.value = true
}

function cancelEditing() {
  isEditing.value = false
  editableSummary.value = props.noteOverview ? props.noteOverview.summary : ''
}

async function saveSummary() {
  try {
    await noteOverviewStore.addOrUpdateNoteOverview(props.currentNoteId, editableSummary.value)
    isEditing.value = false
    ElMessage.success('Summary saved successfully')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('Failed to save summary:', error)
    ElMessage.error('Failed to save summary')
  }
}

async function generateOverview() {
  if (!props.currentNote) return

  generatingOverview.value = ''
  isGenerating.value = true
  isInterrupted.value = false

  const noteContent = props.currentNote.content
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
      await noteOverviewStore.addOrUpdateNoteOverview(props.currentNoteId, response)
      editableSummary.value = response
      isEditing.value = true
      ElMessage.success('概述生成成功，现在您可以编辑它')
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
</script>

<style scoped>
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

.overview-container {
  margin-bottom: 12px;
}

.summary-display {
  min-height: 60px;
  line-height: 1.5;
  color: #333;
}

.generating-summary {
  min-height: 60px;
  padding: 8px;
  background-color: #f5f5f5;
  border-radius: 4px;
}

.overview-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

.overview-actions .el-button {
  padding: 8px 12px;
}

.edit-button {
  opacity: 0.7;
  transition: opacity 0.3s;
}

.edit-button:hover {
  opacity: 1;
}
</style>
