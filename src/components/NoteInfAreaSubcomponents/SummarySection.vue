<template>
  <section class="section-card summary-section" :class="{ editing: isEditing }">
    <template v-if="!isEditing">
      <header class="section-header">
        <div class="section-title-wrapper">
          <span class="section-icon"><Newspaper /></span>
          <Heading3 class="section-title">笔记总结</Heading3>
          <CircleCheck v-if="isInVectorStore" class="knowledge-base-icon" aria-label="已同步到知识库" />
        </div>
        <div class="header-actions">
          <UiButton
            variant="ghost"
            :loading="isGenerating"
            @click="generateAndSyncSummary"
          >
            生成
          </UiButton>
          <UiButton
            icon-only
            variant="ghost"
            title="编辑总结"
            aria-label="编辑总结"
            @click="$emit('startEditing')"
          >
            <template #icon><Ellipsis /></template>
          </UiButton>
        </div>
      </header>
      <div class="summary-display">
        <p v-if="showEmptyContentMessage" class="empty-content-message">当前笔记内容为空，写下一些内容后即可生成总结。</p>
        <p v-else-if="editableSummary">{{ editableSummary }}</p>
        <p v-else class="empty-content-message">尚无总结。可以手动编辑，或让 AI 提炼当前笔记。</p>
      </div>
    </template>

    <template v-else>
      <div class="editing-container">
        <header class="editing-header">
          <div class="header-left">
            <UiButton icon-only variant="ghost" title="返回" aria-label="结束编辑" @click="$emit('finishEditing')">
              <template #icon><ArrowLeft /></template>
            </UiButton>
            <div>
              <h4>编辑总结</h4>
              <span>总结会作为知识检索的概览信息</span>
            </div>
          </div>
          <div class="summary-actions">
            <UiButton variant="danger" @click="deleteSummary">删除</UiButton>
            <UiButton variant="primary" @click="saveSummary">保存</UiButton>
          </div>
        </header>

        <label class="field-group">
          <span>当前总结</span>
          <textarea v-model="editableSummary" rows="6" placeholder="记录这篇笔记的核心观点…" />
        </label>

        <div class="generated-summary">
          <div class="generated-summary__header">
            <div>
              <strong>AI 候选</strong>
              <span>生成结果不会自动覆盖当前总结</span>
            </div>
            <UiButton variant="secondary" :loading="isGenerating" @click="generateOverview">重新生成</UiButton>
          </div>
          <textarea
            v-model="generatedSummary"
            rows="6"
            placeholder="生成的总结将显示在这里"
            readonly
          />
          <div class="summary-actions">
            <UiButton variant="ghost" :disabled="!generatedSummary" @click="discardGeneratedSummary">丢弃</UiButton>
            <UiButton variant="secondary" :disabled="!generatedSummary" @click="editGeneratedSummary">调整</UiButton>
            <UiButton variant="primary" :disabled="!generatedSummary" @click="addGeneratedSummary">采用</UiButton>
          </div>
        </div>
      </div>
    </template>
  </section>

  <UiDialog v-model="summaryDialogVisible" title="调整候选总结">
    <label class="dialog-field">
      <span>总结内容</span>
      <textarea v-model="editingGeneratedSummary" rows="8" />
    </label>
    <template #footer>
      <UiButton variant="ghost" @click="summaryDialogVisible = false">取消</UiButton>
      <UiButton variant="primary" @click="saveEditedGeneratedSummary">保存候选</UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import { ArrowLeft, CircleCheck, Ellipsis, Newspaper } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import type { JSONContent } from '@tiptap/core'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useNoteStore } from '@/store/noteStore'
import { toast } from '@/services/feedback'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'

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
    toast.success('总结已保存')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('Failed to save summary:', error)
    toast.error('保存总结失败')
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
    toast.success('概述生成成功，您可以查看并编辑它')
  } catch (error) {
    console.error('生成概述失败:', error)
    toast.error('生成概述失败')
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
    toast.success('总结已删除')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('Failed to delete summary:', error)
    toast.error('删除总结失败')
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
    toast.success('笔记总结已生成并同步到向量库')
    emit('fetchNoteDetails')
  } catch (error) {
    console.error('生成和同步笔记总结失败:', error)
    toast.error('生成和同步笔记总结失败')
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
  font-size: var(--app-text-base);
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
  font-size: var(--app-text-xs);
  padding: 6px 10px;
}



.summary-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px; /* 减小底部间距 */
}

.summary-header h4 {
  font-size: var(--app-text-sm);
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
  font-size: var(--app-text-xs);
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
  color: var(--success);
  font-size: var(--app-text-sm);
}

/* 确保图标垂直对齐 */
.section-title-wrapper {
  display: flex;
  align-items: center;
}
</style>

<style scoped>
.summary-section.section-card {
  height: auto;
  min-height: 0;
  padding: 0.9rem;
  overflow: visible;
  border: 0;
  border-radius: var(--radius-overlay);
  background: var(--foreground-3);
  box-shadow: var(--shadow-flat);
  color: var(--foreground);
  font-size: var(--app-text-xs);
}

.summary-section .section-header {
  margin: 0 0 0.7rem;
}

.section-title-wrapper,
.header-actions,
.header-left,
.summary-actions,
.generated-summary__header {
  display: flex;
  align-items: center;
}

.section-title-wrapper {
  min-width: 0;
  gap: 0.5rem;
}

.section-icon {
  display: grid;
  width: 1.75rem;
  height: 1.75rem;
  flex: 0 0 auto;
  place-items: center;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  color: var(--foreground);
}

.summary-section .section-title {
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 650;
}

.header-actions {
  gap: 0.2rem;
}

.knowledge-base-icon {
  margin-left: 0;
  color: var(--success-text);
}

.summary-display {
  min-height: 0;
  overflow: visible;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  line-height: 1.65;
}

.summary-display p {
  margin: 0;
  white-space: pre-wrap;
}

.empty-content-message {
  padding: 0.25rem 0;
  color: var(--foreground-subtle);
  text-align: left;
}

.summary-section.editing {
  padding: 0.9rem;
}

.editing-container {
  height: auto;
  overflow: visible;
  gap: 0.85rem;
}

.editing-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.header-left {
  min-width: 0;
  gap: 0.45rem;
}

.header-left h4,
.generated-summary__header strong {
  display: block;
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-xs);
  font-weight: 650;
}

.header-left span,
.generated-summary__header span {
  display: block;
  margin-top: 0.15rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.summary-actions {
  justify-content: flex-end;
  margin: 0;
  gap: 0.35rem;
}

.field-group,
.dialog-field {
  display: grid;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-weight: 550;
  gap: 0.4rem;
}

.field-group textarea,
.generated-summary textarea,
.dialog-field textarea {
  width: 100%;
  min-height: 7.5rem;
  padding: 0.65rem 0.7rem;
  resize: vertical;
  border: 0;
  border-radius: var(--radius-component);
  outline: none;
  background: var(--background);
  color: var(--foreground);
  box-shadow: var(--shadow-flat);
  font: inherit;
  font-size: var(--app-text-xs);
  line-height: 1.6;
}

.field-group textarea:focus,
.generated-summary textarea:focus,
.dialog-field textarea:focus {
  box-shadow: 0 0 0 2px var(--ring);
}

.field-group textarea::placeholder,
.generated-summary textarea::placeholder {
  color: var(--foreground-subtle);
}

.generated-summary {
  display: grid;
  padding-top: 0.8rem;
  border-top: 1px solid var(--border);
  gap: 0.55rem;
}

.generated-summary__header {
  justify-content: space-between;
  gap: 0.5rem;
}
</style>
