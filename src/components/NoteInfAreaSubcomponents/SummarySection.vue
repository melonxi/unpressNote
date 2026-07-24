<template>
  <div class="section-card summary-section" :class="{ 'editing': isEditing }">


    <template v-if="!isEditing">
      <div class="section-header">
        <div class="section-title-wrapper">
          <newspaper-folding theme="outline" size="18" />
          <h3 class="section-title">笔记总结</h3>
          <el-icon v-if="isInVectorStore" class="knowledge-base-icon">
            <circle-check-filled />
          </el-icon>
        </div>
        <div class="header-actions">
          <el-button
            class="generate-btn"
            @click="generateAndSyncSummary"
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
      <div class="summary-display">
        <template v-if="showEmptyContentMessage">
          <div class="empty-content-message">当前笔记内容为空</div>
        </template>
        <template v-else>
          {{ editableSummary || '暂无总结' }}
        </template>
      </div>
    </template>

    <template v-else>
      <div class="editing-container">
        <div class="summary-columns">
          <div class="current-summary">
            <div class="summary-header">
              <div class="header-left">
                <el-button class="finish-editing-btn" @click="$emit('finishEditing')" size="small">
                  <left theme="outline" size="18" />
                </el-button>
                <h4>当前总结</h4>
              </div>
              <div class="summary-actions">
                <el-button @click="saveSummary" type="primary" size="small">保存</el-button>
                <el-button @click="deleteSummary" size="small" type="danger">删除</el-button>
              </div>
            </div>
            <el-input
              v-model="editableSummary"
              type="textarea"
              :rows="6"
              placeholder="Note overview"
            />
          </div>

          <div class="generated-summary">
            <div class="summary-header">
              <h4>生成总结</h4>
              <div class="summary-actions">
                <el-button class="generate-btn" @click="generateOverview" :loading="isGenerating" size="small">
                  {{ isGenerating ? '生成中...' : '生成' }}
                </el-button>
                <el-button @click="addGeneratedSummary" size="small" :disabled="!generatedSummary">添加</el-button>
                <el-button @click="editGeneratedSummary" size="small" :disabled="!generatedSummary">编辑</el-button>
                <el-button @click="discardGeneratedSummary" size="small" :disabled="!generatedSummary">丢弃</el-button>
              </div>
            </div>
            <el-input
              v-model="generatedSummary"
              type="textarea"
              :rows="6"
              placeholder="生成的总结将显示在这里"
              :readonly="true"
            />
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

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { JSONContent } from '@tiptap/core'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useNoteStore } from '@/store/noteStore'
import { ElMessage } from 'element-plus'
import { NewspaperFolding, Left, MoreOne } from '@icon-park/vue-next'
import { CircleCheckFilled } from '@element-plus/icons-vue'

defineProps<{ isEditing?: boolean }>()

const emit = defineEmits<{
  startEditing: []
  finishEditing: []
  fetchNoteDetails: []
}>()

const noteOverviewStore = useNoteOverviewStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => {
  const noteId = currentNoteId.value
  return noteId ? noteStore.noteTreeMap[noteId] : null
})
const currentNoteContent = computed(() => {
  const noteId = currentNoteId.value
  return noteId ? noteStore.noteContents[noteId] || null : null
})

const editableSummary = ref('')
const isGenerating = ref(false)
const generatedSummary = ref('')
const summaryDialogVisible = ref(false)
const editingGeneratedSummary = ref('')

const currentSummary = computed(() => {
  const overview = noteOverviewStore.noteOverviews.find(o => o.noteId === currentNoteId.value)
  return overview?.summary ?? ''
})

// 添加向量库状态检查
const isInVectorStore = ref(false)

// 检查笔记是否在向量库中的函数
async function checkVectorStoreStatus() {
  if (currentNoteId.value) {
    try {
      isInVectorStore.value = await window.electronAPI.hasNoteInVectorStore(currentNoteId.value)
    } catch (error) {
      console.error('检查向量库状态失败:', error)
    }
  }
}

// 监听当前笔记ID变化
watch(currentNoteId, async () => {
  await checkVectorStoreStatus()
  // 更新可编辑摘要为当前笔记的摘要
  editableSummary.value = currentSummary.value
})

// 在组件挂载时检查状态
onMounted(async () => {
  await checkVectorStoreStatus()
  if (currentNoteId.value) {
    editableSummary.value = currentSummary.value
  }
})


async function saveSummary() {
  const noteId = currentNoteId.value
  if (!noteId) return

  try {
    await noteOverviewStore.addOrUpdateSummary(noteId, editableSummary.value)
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
function extractAllTextContent(node: JSONContent | JSONContent[] | null | undefined): string {
  if (!node) return ''

  if (Array.isArray(node)) {
    return node.map((item) => extractAllTextContent(item)).join('').trim()
  }

  let textContent = ''
  if (node.type === 'text' && node.text) {
    textContent += `${node.text} `
  } else if (node.content) {
    textContent += extractAllTextContent(node.content)
  }

  if (node.type === 'heading') {
    textContent += '\n'
  }

  return textContent.trim()
}

async function generateOverview() {
  const noteId = currentNoteId.value
  if (!noteId || !currentNote.value) return

  isGenerating.value = true
  generatedSummary.value = ''

  try {
    const noteContent = currentNoteContent.value
    console.log('原始笔记内容:', noteContent)

    const extractedText = extractAllTextContent(noteContent)
    console.log('提取的文本内容:', extractedText)

    const response = await noteOverviewStore.generateSummary(noteId, extractedText)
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
  const noteId = currentNoteId.value
  if (!noteId) return

  try {
    await noteOverviewStore.deleteSummary(noteId)
    editableSummary.value = ''
    ElMessage.success('Summary deleted successfully')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('Failed to delete summary:', error)
    ElMessage.error('Failed to delete summary')
  }
}

const showEmptyContentMessage = ref(false)

async function generateAndSyncSummary() {
  const noteId = currentNoteId.value
  if (!noteId) return

  const extractedText = extractAllTextContent(currentNoteContent.value)

  if (!extractedText.trim()) {
    showEmptyContentMessage.value = true
    return
  }

  showEmptyContentMessage.value = false
  isGenerating.value = true

  try {
    // 生成总结
    const generatedSummary = await noteOverviewStore.generateSummary(noteId, extractedText)
    editableSummary.value = generatedSummary

    // 保存到笔记概述存储
    await noteOverviewStore.addOrUpdateSummary(noteId, generatedSummary)

    // 检查笔记是否已存在于向量库
    const exists = await window.electronAPI.hasNoteInVectorStore(noteId)

    // 根据存在状态选择适当的操作
    if (exists) {
      await window.electronAPI.updateNoteToVectorStore(noteId, generatedSummary)
      console.log('更新笔记向量存储')
    } else {
      await window.electronAPI.addNoteToVectorStore(noteId, generatedSummary)
      console.log('添加笔记到向量存储')
    }

    await checkVectorStoreStatus() // 添加这行来更新状态
    ElMessage.success('笔记总结已生成并同步到向量库')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('生成和同步笔记总结失败:', error)
    ElMessage.error('生成和同步笔记总结失败')
  } finally {
    isGenerating.value = false
  }
}
</script>

<style scoped>
.section-card, .section-card.editing {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;
  background-color: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light);
  font-size: var(--font-size-xxsmall);
  height: 100%; /* 确保高度为100% */
  display: flex;
  flex-direction: column;
  position: relative;
  min-height: 0; /* 添加这一行 */
  overflow: hidden; /* 确保外层容器不滚动 */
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
  flex: 1;  /* 修改这里 */
  overflow-y: auto;
  min-height: 0; /* 添加这一行 */
}

.editing-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden; /* 改为 hidden，防止整体滚动 */
}

.summary-section.editing {
  padding-left: 8px; /* 为返回按钮留出空间 */
  padding-right: 8px;
  padding-top: 16px;
  padding-bottom: 8px;
}

.summary-columns {
  display: flex;
  gap: 16px;
  height: 100%;
  min-width: 800px;
  overflow-x: auto; /* 保持水平滚动 */
  overflow-y: hidden; /* 禁止整体垂直滚动 */
}

.current-summary, .generated-summary {
  flex: 1;
  min-width: 250px;
  display: flex;
  flex-direction: column;
  overflow: hidden;

}

.current-summary :deep(.el-textarea__inner),
.generated-summary :deep(.el-textarea__inner) {
  height: 130px !important; /* 固定高度，使用 !important 覆盖可能的其他样式 */
  min-height: unset !important; /* 移除最小高度限制 */
  max-height: 130px !important; /* 确保最大高度也被限制 */
  overflow-y: auto;
  resize: none; /* 禁止手动调整大小 */
}

/* 优化文本区域的滚动条样式 */
.current-summary :deep(.el-textarea__inner)::-webkit-scrollbar,
.generated-summary :deep(.el-textarea__inner)::-webkit-scrollbar {
  width: 6px;
}

.current-summary :deep(.el-textarea__inner)::-webkit-scrollbar-thumb,
.generated-summary :deep(.el-textarea__inner)::-webkit-scrollbar-thumb {
  background: var(--el-border-color);
  border-radius: 3px;
}

.summary-actions {
  margin-top: 10px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.finish-editing-btn {

  border: none;
  background-color: transparent;
  color: var(--el-color-primary);
}

.finish-editing-btn:hover {
  background-color: var(--el-color-primary-light-9);
}

.generate-btn {
  font-size: 12px;
  padding: 6px 10px;
}



.summary-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px; /* 减小底部间距 */
}

.summary-header h4 {
  font-size: 14px;
  color: var(--el-text-color-primary);
  margin: 0; /* 移除标题的默认边距 */
  line-height: 1.2; /* 减小行高 */
}

.summary-actions {
  display: flex;
  gap: 8px;
  margin: 0; /* 移除默认边距 */
}

/* 如果按钮太拥挤，可以调整按钮的大小 */
.summary-actions .el-button {
  padding: 6px 10px;
  font-size: 12px;
}

/* ... 其他样式保持不变 ... */

/* 优化滚动条样式（可选） */
.editing-container::-webkit-scrollbar {
  height: 8px;
}

.editing-container::-webkit-scrollbar-track {
  background: var(--el-fill-color-lighter);
}

.editing-container::-webkit-scrollbar-thumb {
  background: var(--el-border-color);
  border-radius: 4px;
}

.empty-content-message {
  color: var(--el-text-color-secondary);
  text-align: center;
  padding: 20px 0;
}

/* 添加向量库图标样式 */
.knowledge-base-icon {
  margin-left: 8px;
  color: #4CAF50;
  font-size: 14px;
}

/* 确保图标垂直对齐 */
.section-title-wrapper {
  display: flex;
  align-items: center;
}
</style>

