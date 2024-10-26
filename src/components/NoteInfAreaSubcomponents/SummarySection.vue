<template>
  <div class="section-card summary-section" :class="{ 'editing': isEditing }">
    <template v-if="isEditing">
      <el-button class="finish-editing-btn" @click="$emit('finishEditing')" size="small">
        <left theme="outline" size="18" />
      </el-button>
    </template>
    
    <template v-if="!isEditing">
      <div class="section-header">
        <div class="section-title-wrapper" @click="$emit('startEditing')">
          <newspaper-folding theme="outline" size="18" />
          <h3 class="section-title">笔记总结</h3>
        </div>
        <el-tooltip
          :content="isGenerateDisabled ? '当前笔记内容为空' : '生成笔记总结'"
          placement="top"
          :disabled="!isGenerateDisabled"
        >
          <el-button 
            class="generate-btn" 
            @click="generateAndSyncSummary" 
            :loading="isGenerating" 
            :disabled="isGenerateDisabled"
            size="small"
          >
            {{ isGenerating ? '生成中...' : '生成' }}
          </el-button>
        </el-tooltip>
      </div>
      <div class="summary-display">{{ editableSummary || '暂无总结' }}</div>
    </template>
    
    <template v-else>
      <div class="editing-container">
        <div class="current-summary">
          <h4>当前总结</h4>
          <el-input
            v-model="editableSummary"
            type="textarea"
            :rows="6"
            placeholder="Note overview"
          />
          <div class="summary-actions">
            <el-button @click="saveSummary" type="primary" size="small">保存</el-button>
            <el-button @click="deleteSummary" size="small" type="danger">删除</el-button>
          </div>
        </div>
        
        <div class="generated-summary">
          <h4>生成总结</h4>
          <el-input
            v-model="generatedSummary"
            type="textarea"
            :rows="6"
            placeholder="生成的总结将显示在这里"
            :readonly="true"
          />
          <div class="summary-actions">
            <el-button class="generate-btn" @click="generateOverview" :loading="isGenerating" size="small">
              {{ isGenerating ? '生成中...' : '生成' }}
            </el-button>
            <el-button @click="addGeneratedSummary" size="small" :disabled="!generatedSummary">添加</el-button>
            <el-button @click="editGeneratedSummary" size="small" :disabled="!generatedSummary">编辑</el-button>
            <el-button @click="discardGeneratedSummary" size="small" :disabled="!generatedSummary">丢弃</el-button>
          </div>
        </div>
      </div>
    </template>
  </div>

  <el-dialog v-model="summaryDialogVisible" title="编辑" width="50%">
    <el-input v-model="editingGeneratedSummary" type="textarea" :rows="6"></el-input>
    <template #footer>
      <span class="dialog-footer">
        <el-button @click="summaryDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveEditedGeneratedSummary">保存</el-button>
      </span>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, watch, onMounted, computed } from 'vue'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useNoteStore } from '@/store/noteStore'
import { ElMessage } from 'element-plus'
import { NewspaperFolding } from '@icon-park/vue-next'
import { Left } from '@icon-park/vue-next'
import { useRagStore } from '@/store/ragStore'

const props = defineProps({
  isEditing: Boolean
})

const emit = defineEmits(['startEditing', 'finishEditing', 'fetchNoteDetails'])

const noteOverviewStore = useNoteOverviewStore()
const noteStore = useNoteStore()
const ragStore = useRagStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])
const currentNoteContent = computed(() => {
  if (currentNoteId.value) {
    return noteStore.getNoteContent(currentNoteId.value)
  }
  return null
})

const editableSummary = ref('')
const isGenerating = ref(false)
const generatedSummary = ref('')
const summaryDialogVisible = ref(false)
const editingGeneratedSummary = ref('')

const currentSummary = computed(() => {
  const overview = noteOverviewStore.noteOverviews.find(o => o.noteId === currentNoteId.value)
  return overview ? overview.summary : ''
})

watch(currentNoteId, (newNoteId) => {
  if (newNoteId) {
    editableSummary.value = currentSummary.value
    generatedSummary.value = noteOverviewStore.getGeneratedSummary(newNoteId)
  }
}, { immediate: true })

onMounted(() => {
  if (currentNoteId.value) {
    editableSummary.value = currentSummary.value
  }
})

async function saveSummary() {
  try {
    await noteOverviewStore.addOrUpdateSummary(currentNoteId.value, editableSummary.value)
    ElMessage.success('Summary saved successfully')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('Failed to save summary:', error)
    ElMessage.error('Failed to save summary')
  }
}

/**
 * 从 Tiptap JSON 结构中递归提取所有文本内容
 * @param {Object|Array} node - Tiptap JSON 结构或节点数组
 * @returns {string} 提取的文本内容
 */
function extractAllTextContent(node) {
  let textContent = '';

  if (Array.isArray(node)) {
    // 如果是数组，递归处理每个元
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

async function generateOverview() {
  if (!currentNote.value) return

  isGenerating.value = true
  generatedSummary.value = ''

  try {
    const noteContent = currentNoteContent.value
    console.log('原始笔记内容:', noteContent)

    const extractedText = extractAllTextContent(noteContent)
    console.log('提取的文本内容:', extractedText)

    const response = await noteOverviewStore.generateSummary(currentNoteId.value, extractedText)
    console.log('生成的总结:', response)

    generatedSummary.value = response
    ElMessage.success('概述生成成功，您可以查看并编辑它')
  } catch (error) {
    console.error('生成概述失败:', error)
    ElMessage.error('生成概述失败')
  } finally {
    isGenerating.value = false
  }
}

function addGeneratedSummary() {
  editableSummary.value = generatedSummary.value
  saveSummary()
  discardGeneratedSummary()
}

function editGeneratedSummary() {
  editingGeneratedSummary.value = generatedSummary.value
  summaryDialogVisible.value = true
}

function discardGeneratedSummary() {
  generatedSummary.value = ''
  noteOverviewStore.clearGeneratedSummary(currentNoteId.value)
}

function saveEditedGeneratedSummary() {
  generatedSummary.value = editingGeneratedSummary.value
  summaryDialogVisible.value = false
}

async function deleteSummary() {
  try {
    await noteOverviewStore.deleteSummary(currentNoteId.value)
    editableSummary.value = ''
    ElMessage.success('Summary deleted successfully')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('Failed to delete summary:', error)
    ElMessage.error('Failed to delete summary')
  }
}

async function generateAndSyncSummary() {
  if (isGenerateDisabled.value) return

  isGenerating.value = true

  try {
    const noteContent = currentNoteContent.value
    const extractedText = extractAllTextContent(noteContent)

    const generatedSummary = await noteOverviewStore.generateSummary(currentNoteId.value, extractedText)
    
    // 更新 editableSummary 和保存到 noteOverviews
    editableSummary.value = generatedSummary
    await noteOverviewStore.addOrUpdateSummary(currentNoteId.value, generatedSummary)

    // 将笔记总结写入向量库
    await ragStore.addDocumentToVectorStore(currentNoteId.value, generatedSummary)

    ElMessage.success('笔记总结已生成并同步到向量库')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('生成和同步笔记总结失败:', error)
    ElMessage.error('生成和同步笔记总结失败')
  } finally {
    isGenerating.value = false
  }
}

const isGenerateDisabled = computed(() => {
  const noteContent = currentNoteContent.value
  const extractedText = extractAllTextContent(noteContent)
  return !extractedText.trim()
})
</script>

<style scoped>
.section-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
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

.summary-display {
  flex-grow: 1;
  overflow-y: auto;
}

.editing-container {
  display: flex;
  height: 100%;
}

.current-summary, .generated-summary {
  flex: 1;
  padding: 10px;
}

.summary-actions {
  margin-top: 10px;
}

.finish-editing-btn {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 5px;
  z-index: 1;
}

.generate-btn {
  font-size: 12px;
  padding: 6px 10px;
}

/* ... 其他样式保持不变 ... */
</style>
