<template>
  <div class="ai-history-list">
    <div class="search-container">
      <el-input
        v-model="filterText"
        placeholder="搜索聊天记录"
        size="small"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </div>
    <div class="tree-container">
      <el-tree
        v-if="docTreeData.length > 0"
        ref="docTreeRef"
        class="ai-history-tree"
        :data="docTreeData"
        :props="defaultProps"
        :filter-node-method="filterNode"
        :expand-on-click-node="false"
        node-key="id"
        :current-node-key="docChatStore.currentDocChatId?.toString()"
        @node-click="handleDocNodeClick"
        :show-checkbox="docChatStore.isSelectionMode"
        @check="handleDocCheck"
        :default-checked-keys="docChatStore.selectedDocChats"
      >
        <template #default="{ node, data }">
          <span class="custom-tree-node">
            <span class="node-content">
              <icon-communication theme="outline" class="chat-icon" />
              <el-tooltip 
                :content="data.title" 
                placement="left"
                :hide-after="0"
                :show-after="100"
                :show-arrow="false"
              >
                <span class="node-label">{{ data.title }}</span>
              </el-tooltip>
              <el-icon v-if="isInVectorStore(data.id)" class="knowledge-base-icon">
                <CircleCheckFilled />
              </el-icon>
            </span>
            <span class="node-actions">
              <el-dropdown @command="(command: string) => handleDocCommand(command, data)" trigger="click">
                <el-icon class="action-icon" @click.stop>
                  <more-two theme="outline" />
                </el-icon>
                <template #dropdown>
                  <el-dropdown-menu>
                    <!-- 基本操作组 -->
                    <el-dropdown-item command="rename">
                      <el-icon><FileEditingOne theme="outline" /></el-icon>重命名
                    </el-dropdown-item>
                    
                    <!-- 知识库操作组 -->
                    <el-dropdown-item :command="isInVectorStore(data.id) ? 'removeFromVector' : 'addToVector'">
                      <el-icon>
                        <component :is="iconComponents[isInVectorStore(data.id) ? 'DatabaseSuccess' : 'DatabaseSync']" />
                      </el-icon>
                      {{ isInVectorStore(data.id) ? '从向量库移除' : '添加到向量库' }}
                    </el-dropdown-item>
                    
                    <!-- 危险操作组 -->
                    <el-dropdown-item command="delete" divided>
                      <el-icon><DeleteOne theme="outline" /></el-icon>删除
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </span>
          </span>
        </template>
      </el-tree>
      <div v-else class="empty-state">
        <el-icon><IconCommunication theme="outline" /></el-icon>
        <span>没有聊天记录</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useDocChatStore, type DocChatRecord } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { useRagStore } from '@/store/ragStore'
import { Delete, MoreFilled, Search, Plus, Minus, Upload, Refresh, Edit, CircleCheckFilled } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Communication as IconCommunication } from '@icon-park/vue-next'
import { FileEditingOne, DeleteOne, AfferentThree, MoreTwo, DatabaseSuccess, DatabaseSync } from '@icon-park/vue-next'
import { storeToRefs } from 'pinia'

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const ragStore = useRagStore()
const filterText = ref('')

interface DocTreeItem {
  id: string
  title: string
}

interface DocTreeInstance {
  filter(value: string): void
  setCurrentKey(key: string | null): void
  setCheckedKeys(keys: Array<string | number>): void
}

interface DocTreeCheckInfo {
  checkedKeys: Array<string | number>
}

const docTreeRef = ref<DocTreeInstance | null>(null)

const defaultProps = {
  children: 'children',
  label: 'title',
}

watch(filterText, (val) => {
  docTreeRef.value?.filter(val)
})

const filterNode = (value: string, data: DocTreeItem) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const docTreeData = computed(() => {
  return docChatStore.docChats.map((chat): DocTreeItem => ({
    id: chat.id,
    title: chat.title,
  }))
})

const handleDocNodeClick = async (data: DocTreeItem) => {
  docChatStore.setCurrentDocChat(data.id)
  // 获取关联的笔记
  const associatedNotes = await docChatStore.getAssociatedNotes(data.id)
  console.log('Associated notes:', associatedNotes)
  // 这里可以添加显示关联笔记的逻辑
}

const handleDocCommand = async (command: string, data: DocTreeItem) => {
  if (command === 'rename') {
    await handleRenameDocChat(data)
  } else if (command === 'delete') {
    await handleDeleteDocChat(data.id)
  } else if (command === 'addToVector' || command === 'removeFromVector') {
    await docChatStore.toggleVectorStore(data.id)
  }
}

const handleDeleteDocChat = async (chatId: string) => {
  try {
    await ElMessageBox.confirm(
      '确定要删除这个文档聊天记录吗？',
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await docChatStore.deleteDocChat(chatId)
    ElMessage.success('文档聊天记录已删除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete doc chat:', error)
      ElMessage.error('删除文档聊天记录失败')
    }
  }
}

watch(() => docChatStore.docChats, async (newDocChats) => {
  if (newDocChats.length > 0) {
    const currentNoteId = noteStore.currentNoteId
    const currentNoteChats = currentNoteId
      ? await docChatStore.getAssociatedChats(currentNoteId)
      : []
    if (currentNoteChats.length > 0) {
      const latestChat = currentNoteChats[0]
      docChatStore.setCurrentDocChat(latestChat.id)
      nextTick(() => {
        docTreeRef.value?.setCurrentKey(latestChat.id.toString())
      })
    }
  }
}, { deep: true })


const handleDocCheck = (_data: DocTreeItem, { checkedKeys }: DocTreeCheckInfo) => {
  docChatStore.setSelectedDocChats(checkedKeys.filter((key): key is string => typeof key === 'string'))
}

watch(() => docChatStore.selectedDocChats, (newSelectedDocChats) => {
  nextTick(() => {
    if (docTreeRef.value) {
      docTreeRef.value.setCheckedKeys(newSelectedDocChats)
    }
  })
})

watch(() => docChatStore.isSelectionMode, (newValue) => {
  if (!newValue) {
    // 当退出选择模式时，清除所有选中状态
    docTreeRef.value?.setCheckedKeys([])
  }
})

const handleRenameDocChat = async (chat: DocTreeItem) => {
  try {
    const { value } = await ElMessageBox.prompt('请输入新的聊天名称', '重命名聊天', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      inputValue: chat.title,
      inputValidator: (value: string) => {
        return value.trim().length > 0 || '聊天名称不能为空'
      },
    })
    
    if (value && value.trim()) {
      await docChatStore.updateDocChatTitle(chat.id, value.trim())
      ElMessage.success('聊天已重命名')
    }
  } catch (error) {
    if (error !== 'cancel') {
      console.error('重命名聊天失败:', error)
      ElMessage.error('重命名聊天失败')
    }
  }
}

// 添加图标组件映射
const iconComponents = {
  FileEditingOne,
  DeleteOne,
  AfferentThree,
  MoreTwo,
  DatabaseSuccess,
  DatabaseSync,
}

// 使用 storeToRefs 获取响应式引用
const { isInVectorStore } = storeToRefs(docChatStore)
</script>

<style scoped>
.ai-history-list {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
}

.search-container {
  padding-top: 8px;
  padding-left: 16px;
  padding-right: 16px;
  flex-shrink: 0;
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  background-color: transparent;
  padding-top: 8px;
  padding-bottom: 8px;
  padding-left: 16px;
  padding-right: 16px;
  display: flex;
  flex-direction: column;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-xsmall);
  min-width: 0;
  padding-left: 8px;
  padding-right: 8px;
}

.node-content {
  display: flex;
  align-items: center;
  cursor: pointer;
  flex: 1;
  min-width: 0;
}

.node-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: 8px;
  min-width: 0;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden;
  flex-shrink: 0;
}

.chat-icon,
.action-icon {
  flex-shrink: 0;
  font-size: 16px;
}

.chat-icon {
  margin-right: 8px;
}

.action-icon {
  margin-left: 8px;
  color: var(--gray-5);
  cursor: pointer;
}

.action-icon:hover {
  color: var(--primary-color);
}

:deep(.el-tree-node__content:hover) .node-actions {
  visibility: visible;
}

.el-dropdown-item .el-icon {
  margin-right: 5px;
  font-size: 16px;
  vertical-align: middle;
}

.chat-title {
  display: none;
}

.more-button {
  visibility: hidden;
  padding-right: 4px;
}

:deep(.el-tree-node__content:hover) .more-button {
  visibility: visible;
}

:deep(.el-tree-node__expand-icon) {
  display: none;
}

:deep(.el-tree) {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
  border-radius: 4px;
  transition: all 0.3s;
  display: flex;
  align-items: center;
  padding-right: 0px !important;
  background-color: transparent;
  color: var(--gray-5);
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--gray-3);
  color: var(gray-5);
}

:deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--gray-3);
  color: var(gray-5);
}

:deep(.el-tree-node__content:active) {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

:deep(.el-checkbox) {
  margin-right: 4px;
}

.demo-tabs {
  display: flex;
  flex-direction: column;
  height: 100%;
}

:deep(.el-tabs__header) {
  margin-bottom: 0;
}

:deep(.el-tabs__nav-wrap) {
  padding: 0 16px;
}

:deep(.el-tabs__nav) {
  width: 100%;
  display: flex;
}

:deep(.el-tabs__item) {
  flex: 1;
  text-align: center;
  padding: 0 20px;
  height: 40px;
  line-height: 40px;
  font-size: 14px;
  color: var(--gray-5);
  transition: all 0.3s;
}

:deep(.el-tabs__item.is-active) {
  color: var(--primary-color);
  font-weight: bold;
}

:deep(.el-tabs__active-bar) {
  height: 3px;
  border-radius: 1.5px;
  background-color: var(--primary-color);
}

:deep(.el-tabs__content) {
  flex: 1;
  overflow-y: auto;
}

.knowledge-base-icon {
  margin-left: 5px;
  color: #4CAF50; /* 绿色 */
  font-size: 16px;
  flex-shrink: 0;
  visibility: visible; /* 确保图标始终可见 */
}

/* 确保图标不会被压缩 */
.chat-icon,
.action-icon,
.knowledge-base-icon {
  flex-shrink: 0;
  font-size: 16px;
}

/* 确保图标在hover时保持可见 */
.node-content .knowledge-base-icon {
  visibility: visible;
}

.empty-state {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 14px;
  height: 100%;
}

.empty-state .el-icon {
  font-size: 32px;
  margin-bottom: 8px;
}

/* 添加以下样式 */
.search-container :deep(.el-input__wrapper) {
  padding: 0 11px;
  height: 32px;  /* 确保高度一致 */
}

.search-container :deep(.el-input-group__prepend),
.search-container :deep(.el-input-group__append) {
  padding: 0;
  background-color: var(--el-fill-color-blank);
}

/* 确保图标大小一致 */
.search-container :deep(.el-input__prefix) {
  font-size: 12px;
}
</style>
