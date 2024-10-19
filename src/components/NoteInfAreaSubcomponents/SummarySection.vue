<template>
  <div class="card overview-section">
    <h3>总结</h3>
    <div class="overview-container">
      <el-input
        v-if="isEditing"
        v-model="editableSummary"
        type="textarea"
        :rows="4"
        placeholder="Note overview"
      />
      <div v-else class="summary-display">{{ editableSummary || 'No overview available' }}</div>
    </div>
    <div class="overview-actions">
      <el-button v-if="isEditing" @click="saveSummary" type="primary" size="small">保存</el-button>
      <el-button v-if="isEditing" @click="cancelEditing" size="small">取消</el-button>
      <el-button v-else @click="startEditing" size="small" class="edit-button">编辑</el-button>
      <el-button class="generate-btn" @click="generateOverview" :loading="isGenerating" size="small">
        {{ isGenerating ? '生成中...' : '生成总结' }}
      </el-button>
      <!-- 添加删除按钮 -->
      <el-button v-if="!isEditing && editableSummary" @click="deleteSummary" size="small" type="danger">删除</el-button>
    </div>

    <div v-if="isGenerating || generatedSummary" class="generated-summary">
      <h4>新生成的总结</h4>
      <el-input
        v-model="generatedSummary"
        type="textarea"
        :rows="4"
        placeholder="生成中..."
        :readonly="true"
      />
      <div class="summary-actions" v-if="!isGenerating">
        <el-button @click="addGeneratedSummary" size="small" type="primary">添加</el-button>
        <el-button @click="editGeneratedSummary" size="small">编辑</el-button>
        <el-button @click="discardGeneratedSummary" size="small">丢弃</el-button>
      </div>
    </div>
  </div>

  <el-dialog v-model="summaryDialogVisible" title="编辑总结" width="50%">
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
import { ElMessage, ElButton, ElInput } from 'element-plus'
import Text from '@/components/Text.vue'

const emit = defineEmits(['fetchNoteDetails'])

const noteOverviewStore = useNoteOverviewStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])
const currentNoteContent = computed(() => noteStore.noteContents[currentNoteId.value])

const editableSummary = ref('')
const isEditing = ref(false)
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
    console.log('editableSummary', editableSummary.value)
  }
})

function startEditing() {
  isEditing.value = true
}

function cancelEditing() {
  isEditing.value = false
}

async function saveSummary() {
  try {
    await noteOverviewStore.addOrUpdateSummary(currentNoteId.value, editableSummary.value)
    isEditing.value = false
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

.generated-summary {
  margin-top: 20px;
}

.generated-summary h4 {
  margin-bottom: 10px;
}

.summary-item {
  margin-bottom: 10px;
}

.summary-content {
  font-size: 0.9em;
  line-height: 1.4;
  margin-bottom: 10px;
}

.summary-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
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
