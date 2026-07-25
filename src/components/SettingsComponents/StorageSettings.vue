<template>
  <div class="storage-settings">
    <el-card class="settings-card">
      <template #header>
        <div class="card-header">
          <h3>向量索引管理</h3>
          <p class="section-description">
            删除向量索引将清除相关搜索数据，但不会影响原始内容。
          </p>
        </div>
      </template>
      <div class="button-group">
        <el-button @click="refreshRagStatus">
          刷新RAG状态
        </el-button>
        <el-button @click="handleRebuildRagIndex" type="primary" :loading="isRebuildingRag">
          重建RAG向量索引
        </el-button>
        <el-button @click="handleDeleteIndex('rag')" type="danger" plain>
          删除RAG向量索引
        </el-button>
        <el-button @click="handleDeleteIndex('note')" type="danger" plain>
          删除笔记向量索引
        </el-button>
        <el-button @click="handleDeleteIndex('chat')" type="danger" plain>
          删除对话向量索引
        </el-button>
      </div>
      <div class="status-grid">
        <div class="status-item">
          <span class="status-label">RAG索引</span>
          <span>{{ ragStatus.exists ? '存在' : '不存在' }}</span>
        </div>
        <div class="status-item">
          <span class="status-label">RAG表</span>
          <span>{{ ragStatus.tableExists ? '存在' : '不存在' }}</span>
        </div>
        <div class="status-item">
          <span class="status-label">笔记数</span>
          <span>{{ ragStatus.noteCount }}</span>
        </div>
        <div class="status-item">
          <span class="status-label">Chunk数</span>
          <span>{{ ragStatus.chunkCount }}</span>
        </div>
        <div class="status-item wide">
          <span class="status-label">Embedding</span>
          <span>{{ ragEmbeddingLabel }}</span>
        </div>
        <div class="status-item wide">
          <span class="status-label">目录</span>
          <span class="path-text">{{ ragStatus.vectorStoreDirectory || '-' }}</span>
        </div>
        <div v-if="ragStatus.lastError" class="status-item wide error-text">
          <span class="status-label">错误</span>
          <span>{{ ragStatus.lastError }}</span>
        </div>
      </div>
      <div v-if="isRebuildingRag || rebuildProgress.totalNotes > 0" class="rebuild-progress">
        <div>进度：{{ rebuildProgress.processedNotes }} / {{ rebuildProgress.totalNotes }}</div>
        <div>Indexed chunks：{{ rebuildProgress.indexedChunks }}，Cached chunks：{{ rebuildProgress.cachedChunks }}，Failed notes：{{ rebuildProgress.failedNotes }}</div>
        <div v-if="rebuildProgress.currentNoteTitle">当前：{{ rebuildProgress.currentNoteTitle }}</div>
      </div>
    </el-card>

    <el-card class="settings-card">
      <template #header>
        <div class="card-header">
          <h3>数据存储管理</h3>
          <p class="section-description">
            删除数据存储将清除所有相关数据，此操作不可恢复。
          </p>
        </div>
      </template>
      <div class="button-group">
        <el-button @click="handleClearStore('notes')" type="danger" plain>
          删除所有笔记
        </el-button>
        <el-button @click="handleClearStore('tags')" type="danger" plain>
          删除所有标签
        </el-button>
        <el-button @click="handleClearStore('chats')" type="danger" plain>
          删除所有聊天
        </el-button>
        <el-button @click="handleClearStore('noteOverviews')" type="danger" plain>
          删除所有笔记概览
        </el-button>
      </div>
    </el-card>

    <el-dialog
      v-model="deleteDialogVisible"
      :title="deleteDialogTitle"
      width="400px"
      destroy-on-close
    >
      <p>{{ deleteDialogMessage }}</p>
      <p>请输入 <strong>{{ confirmText }}</strong> 以确认删除：</p>
      <el-input v-model="userInput" placeholder="请输入确认文本" />
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="deleteDialogVisible = false">取消</el-button>
          <el-button
            type="danger"
            :disabled="userInput !== confirmText"
            @click="confirmDelete"
          >
            删除
          </el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { useNoteStore } from '@/store/noteStore'
import { useTagStore } from '@/store/tagStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useGlobalStore } from '@/store/globalStore'
import { computed, onMounted, ref } from 'vue'
import { useRagStore, type RagRebuildSummary } from '@/store/ragStore'
import type { RagIndexStatus } from '@/types/ipc'

const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const noteOverviewStore = useNoteOverviewStore()
const globalStore = useGlobalStore()
const ragStore = useRagStore()

const deleteDialogVisible = ref(false)
const deleteDialogTitle = ref('')
const deleteDialogMessage = ref('')
const userInput = ref('')
const confirmText = ref('')
type IndexType = 'rag' | 'note' | 'chat'
type StoreType = 'notes' | 'tags' | 'chats' | 'noteOverviews'
type PendingDeleteType = '' | `index-${IndexType}` | StoreType

const pendingDeleteType = ref<PendingDeleteType>('')
const isRebuildingRag = ref(false)
const ragStatus = ref<RagIndexStatus>({
  exists: false,
  tableExists: false,
  profile: null,
  noteCount: 0,
  chunkCount: 0,
  vectorStoreDirectory: '',
  lastError: null,
})
const rebuildProgress = ref<RagRebuildSummary>({
  totalNotes: 0,
  processedNotes: 0,
  indexedChunks: 0,
  cachedChunks: 0,
  failedNotes: 0,
  failures: [],
  currentNoteTitle: '',
})

const getErrorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

const ragEmbeddingLabel = computed(() => {
  const profile = ragStatus.value.profile
  if (!profile) return '-'
  return `${profile.embeddingProvider || '-'} / ${profile.embeddingModel || '-'} / ${profile.embeddingDim || '-'}d`
})

const refreshRagStatus = async (): Promise<void> => {
  try {
    ragStatus.value = await ragStore.getRagIndexStatus()
  } catch (error) {
    ElMessage.error(`读取RAG状态失败: ${getErrorMessage(error)}`)
  }
}

const handleRebuildRagIndex = async (): Promise<void> => {
  try {
    await ElMessageBox.confirm(
      '将重新扫描已加入知识库的笔记，并复用未变化 chunk 的缓存。是否继续？',
      '重建RAG向量索引',
      { confirmButtonText: '重建', cancelButtonText: '取消', type: 'warning' },
    )

    isRebuildingRag.value = true
    rebuildProgress.value = {
      totalNotes: 0,
      processedNotes: 0,
      indexedChunks: 0,
      cachedChunks: 0,
      failedNotes: 0,
      failures: [],
      currentNoteTitle: '',
    }
    const result = await ragStore.rebuildRagIndex({
      clearFirst: false,
      onProgress: (progress) => {
        rebuildProgress.value = progress
      },
    })
    ElMessage.success(`RAG重建完成：索引 ${result.indexedChunks} chunks，缓存命中 ${result.cachedChunks} chunks`)
    await refreshRagStatus()
  } catch (error) {
    if (error !== 'cancel') {
      ElMessage.error(`RAG重建失败: ${getErrorMessage(error)}`)
    }
  } finally {
    isRebuildingRag.value = false
  }
}

const handleDeleteIndex = async (type: IndexType): Promise<void> => {
  const confirmMessages: Record<IndexType, string> = {
    rag: '此操作将删除RAG向量索引，不会影响原始内容',
    note: '此操作将删除笔记向量索引，不会影响原始内容',
    chat: '此操作将删除对话向量索引，不会影响原始内容'
  }

  const confirmTexts: Record<IndexType, string> = {
    rag: 'DELETE-RAG-INDEX',
    note: 'DELETE-NOTE-INDEX',
    chat: 'DELETE-CHAT-INDEX'
  }

  deleteDialogTitle.value = '确认删除'
  deleteDialogMessage.value = confirmMessages[type]
  confirmText.value = confirmTexts[type]
  pendingDeleteType.value = `index-${type}`
  userInput.value = ''
  deleteDialogVisible.value = true
}

const handleClearStore = async (type: StoreType): Promise<void> => {
  const confirmMessages: Record<StoreType, string> = {
    notes: '此操作将永久删除所有笔记数据',
    tags: '此操作将永久删除所有标签数据',
    chats: '此操作将永久删除所有聊天记录',
    noteOverviews: '此操作将永久删除所有笔记概览数据'
  }

  const confirmTexts: Record<StoreType, string> = {
    notes: 'DELETE-NOTES',
    tags: 'DELETE-TAGS',
    chats: 'DELETE-CHATS',
    noteOverviews: 'DELETE-OVERVIEWS'
  }

  deleteDialogTitle.value = '确认删除'
  deleteDialogMessage.value = confirmMessages[type]
  confirmText.value = confirmTexts[type]
  pendingDeleteType.value = type
  userInput.value = ''
  deleteDialogVisible.value = true
}

const confirmDelete = async (): Promise<void> => {
  try {
    const type = pendingDeleteType.value
    
    if (type.startsWith('index-')) {
      const indexType = type.replace('index-', '') as IndexType
      switch (indexType) {
        case 'rag':
          await window.electronAPI.deleteSavedRagIndex()
          ElMessage.success('RAG向量索引已删除')
          await refreshRagStatus()
          break
        case 'note':
          await window.electronAPI.deleteSavedNoteIndex()
          ElMessage.success('笔记向量索引已删除')
          break
        case 'chat':
          await window.electronAPI.deleteSavedChatIndex()
          ElMessage.success('对话向量索引已删除')
          break
      }
      globalStore.isVectorStoreInitialized = false
      await globalStore.initializeVectorStores()
    } else {
      switch (type) {
        case 'notes':
          await noteStore.clearAllNotes()
          ElMessage.success('笔记数据已清除')
          break
        case 'tags':
          await tagStore.clearAllTagStore()
          ElMessage.success('标签数据已清除')
          break
        case 'chats':
          await docChatStore.clearAllDocChatsStore()
          ElMessage.success('聊天数据已清除')
          break
        case 'noteOverviews':
          await noteOverviewStore.clearNoteOverviewStore()
          ElMessage.success('笔记概览数据已清除')
          break
      }
    }
    deleteDialogVisible.value = false
  } catch (error) {
    ElMessage.error(`操作失败: ${getErrorMessage(error)}`)
  }
}

onMounted(() => {
  refreshRagStatus()
})
</script>

<style scoped>
.storage-settings {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 800px;
  margin: 0 auto;
}

.settings-card {
  border-radius: 8px;
  box-shadow: 0 1px 2px color-mix(in oklch, var(--foreground) 10%, transparent);
}

.settings-card :deep(.el-card__header) {
  padding: 12px 16px;
  border-bottom: 1px solid var(--foreground-10);
}

.settings-card :deep(.el-card__body) {
  padding: 16px;
}

.card-header {
  margin: 0;
}

h3 {
  margin: 0;
  margin-bottom: 8px;
  font-size: 16px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.section-description {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
}

.button-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.status-grid {
  margin-top: 16px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 16px;
  font-size: 13px;
}

.status-item {
  display: flex;
  gap: 8px;
  min-width: 0;
}

.status-item.wide {
  grid-column: 1 / -1;
}

.status-label {
  flex: 0 0 76px;
  color: var(--el-text-color-secondary);
}

.path-text {
  overflow-wrap: anywhere;
}

.error-text {
  color: var(--el-color-danger);
}

.rebuild-progress {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  font-size: 13px;
  line-height: 1.6;
}

:deep(.el-button) {
  margin: 0;
  border-radius: 4px;
  height: 32px;
  padding: 0 16px;
}

:deep(.el-button--danger.is-plain) {
  background-color: color-mix(in oklch, var(--destructive) 8%, var(--background));
}

:deep(.el-button--danger.is-plain:hover) {
  background-color: var(--el-button-danger-bg-color);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
