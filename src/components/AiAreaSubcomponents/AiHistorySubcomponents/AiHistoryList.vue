<template>
  <div class="ai-history-list">
    <div class="search-container">
      <el-input
        v-model="filterText"
        placeholder="搜索聊天记录"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </div>
    <div class="tree-container">
      <el-tree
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
              <span>{{ data.title }}</span>
            </span>
            <span class="node-actions">
              <el-dropdown @command="(command) => handleDocCommand(command, data)" trigger="click">
                <el-icon class="action-icon" @click.stop>
                  <more-two theme="outline" />
                </el-icon>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item command="rename">
                      <el-icon><FileEditingOne theme="outline" /></el-icon>重命名
                    </el-dropdown-item>
                    <el-dropdown-item command="delete">
                      <el-icon><RecycleBin theme="outline" /></el-icon>删除
                    </el-dropdown-item>
                    <el-dropdown-item command="associate">
                      <el-icon><AfferentThree theme="outline" /></el-icon>关联笔记
                    </el-dropdown-item>
                    <el-dropdown-item command="disassociate">
                      <el-icon><Minus /></el-icon>解除笔记关联
                    </el-dropdown-item>
                    <el-divider />
                    <el-dropdown-item :command="isInVectorStore(data.id) ? 'removeFromVector' : 'addToVector'">
                      <el-icon>
                        <component :is="iconComponents[isInVectorStore(data.id) ? 'DatabaseSuccess' : 'DatabaseSync']" />
                      </el-icon>
                      {{ isInVectorStore(data.id) ? '从向量库移除' : '添加到向量库' }}
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </span>
          </span>
        </template>
      </el-tree>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { useRagStore } from '@/store/ragStore'
import { Delete, MoreFilled, Search, Plus, Minus, Upload, Refresh, Edit, CircleCheckFilled } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Communication as IconCommunication } from '@icon-park/vue-next'
import { FileEditingOne, RecycleBin, AfferentThree, MoreTwo, DatabaseSuccess, DatabaseSync } from '@icon-park/vue-next'

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const ragStore = useRagStore()
const filterText = ref('')
const docTreeRef = ref(null)

const defaultProps = {
  children: 'children',
  label: 'title',
}

watch(filterText, (val) => {
  docTreeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const docTreeData = computed(() => {
  return docChatStore.docChats.map(chat => ({
    id: chat.id,
    title: chat.title,
    noteId: chat.noteId,
  }))
})

const handleDocNodeClick = async (data) => {
  docChatStore.setCurrentDocChat(data.id)
  // 获取关联的笔记
  const associatedNotes = await docChatStore.getAssociatedNotes(data.id)
  console.log('Associated notes:', associatedNotes)
  // 这里可以添加显示关联笔记的逻辑
}

const handleDocCommand = async (command, data) => {
  if (command === 'rename') {
    await handleRenameDocChat(data)
  } else if (command === 'delete') {
    await handleDeleteDocChat(data.id)
  } else if (command === 'associate') {
    await handleAssociateNote(data.id)
  } else if (command === 'disassociate') {
    await handleDisassociateNote(data.id)
  } else if (command === 'addToVector' || command === 'removeFromVector') {
    await handleToggleVector(data)
  }
}

const handleDeleteDocChat = async (chatId) => {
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

const handleAssociateNote = async (chatId) => {
  // 这里添加关联笔记的逻辑
  // 例如，打开一个对话框让用户选择要关联的笔记
  const noteId = await selectNoteToAssociate() // 这个函数需要实现
  if (noteId) {
    await docChatStore.associateChatWithNote(chatId, noteId)
    ElMessage.success('笔记已关联到聊天')
  }
}

const handleDisassociateNote = async (chatId) => {
  // 这里添加解除笔记关联的逻辑
  const noteId = await selectNoteToDisassociate(chatId) // 这个函数需要实现
  if (noteId) {
    await docChatStore.disassociateChatFromNote(chatId, noteId)
    ElMessage.success('��记已从聊天中解除关联')
  }
}

const handleAddToVector = async (chat) => {
  try {
    console.log('Adding chat to vector store:', {
      chatId: chat.id,
      summary: chat.summary,
      chat: chat
    })
    
    // 确保聊天有摘要
    if (!chat.summary) {
      console.log('No summary found, generating new summary...')
      await docChatStore.summarizeAndUpdateDocChat(chat.id)
      // 重新获取更新后的chat对象
      chat = docChatStore.docChats.find(c => c.id === chat.id)
      console.log('Generated summary:', chat.summary)
    }

    // 验证summary是否为字符串
    if (typeof chat.summary !== 'string') {
      console.error('Invalid summary type:', typeof chat.summary)
      throw new Error('Summary must be a string')
    }

    console.log('Calling electronAPI.addChatToVectorStore with:', {
      chatId: chat.id,
      summary: chat.summary
    })
    
    await window.electronAPI.addChatToVectorStore(chat.id, chat.summary)
    ElMessage.success('聊天已添加到向量库')
  } catch (error) {
    console.error('Failed to add chat to vector store:', {
      error,
      errorMessage: error.message,
      errorStack: error.stack,
      chat: chat
    })
    ElMessage.error('添加到向量库失败')
  }
}

const handleUpdateVector = async (chat) => {
  try {
    // 先生成新的摘要
    await docChatStore.summarizeAndUpdateDocChat(chat.id)
    // 更新向量库中的摘要
    await window.electronAPI.updateChatToVectorStore(chat.id, chat.summary)
    ElMessage.success('向量已更新')
  } catch (error) {
    console.error('Failed to update chat vector:', error)
    ElMessage.error('更新向量失败')
  }
}

const handleRemoveFromVector = async (chat) => {
  try {
    await ElMessageBox.confirm(
      '确定要从向量库中移除这个聊天吗？',
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await window.electronAPI.removeChatFromVectorStore(chat.id)
    ElMessage.success('聊天已从向量库中移除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to remove chat from vector store:', error)
      ElMessage.error('从向量库移除失败')
    }
  }
}

watch(() => docChatStore.docChats, (newDocChats) => {
  if (newDocChats.length > 0) {
    const currentNoteId = noteStore.currentNoteId
    const currentNoteChats = newDocChats.filter(chat => chat.noteId === currentNoteId)
    if (currentNoteChats.length > 0) {
      const latestChat = currentNoteChats[0]
      docChatStore.setCurrentDocChat(latestChat.id)
      nextTick(() => {
        docTreeRef.value?.setCurrentKey(latestChat.id.toString())
      })
    }
  }
}, { deep: true })

onMounted(async () => {
  docChatStore.initializeDocChats()
  
  // 获取所有聊天的向量库状态
  try {
    const chats = docChatStore.docChats
    for (const chat of chats) {
      const isInVector = await window.electronAPI.hasChatInVectorStore(chat.id)
      if (isInVector) {
        vectorStoreStatus.value.add(chat.id)
      }
    }
  } catch (error) {
    console.error('Failed to initialize vector store status:', error)
  }
})

const handleDocCheck = (data, { checkedKeys, checkedNodes }) => {
  docChatStore.setSelectedDocChats(checkedKeys)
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

const handleRenameDocChat = async (chat) => {
  try {
    const { value } = await ElMessageBox.prompt('请输入新的聊天名称', '重命名聊天', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      inputValue: chat.title,
      inputValidator: (value) => {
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

// 添加向量库状态跟踪
const vectorStoreStatus = ref(new Set())

// 添加检查向量库状态的方法
const isInVectorStore = (chatId) => {
  return vectorStoreStatus.value.has(chatId)
}

// 新的统一处理向量操作的方法
const handleToggleVector = async (chat) => {
  try {
    const isInVector = isInVectorStore(chat.id)
    
    if (!isInVector) {
      // 添加到向量库
      if (!chat.summary) {
        console.log('No summary found, generating new summary...')
        await docChatStore.summarizeAndUpdateDocChat(chat.id)
        // 重新获取更新后的chat对象
        chat = docChatStore.docChats.find(c => c.id === chat.id)
        console.log('Generated summary:', chat.summary)
      }

      await window.electronAPI.addChatToVectorStore(chat.id, chat.summary)
      vectorStoreStatus.value.add(chat.id)
      ElMessage.success('聊天已添加到向量库')
    } else {
      // 从向量库移除
      await window.electronAPI.removeChatFromVectorStore(chat.id)
      vectorStoreStatus.value.delete(chat.id)
      ElMessage.success('聊天已从向量库中移除')
    }
  } catch (error) {
    console.error('Failed to toggle vector store status:', error)
    ElMessage.error(isInVector ? '从向量库移除失败' : '添加到向量库失败')
  }
}

// 添加图标组件映射
const iconComponents = {
  FileEditingOne,
  RecycleBin,
  AfferentThree,
  MoreTwo,
  DatabaseSuccess,
  DatabaseSync,
}
</script>

<style scoped>
.ai-history-list {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
}

.search-container {
  padding: var(--padding);
  padding-left: 16px;
  padding-right: 16px;
  flex-shrink: 0;
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  background-color: transparent;
  padding: 16px;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-xsmall);
  padding-right: 8px;
  padding-left: 8px;
}

.node-content {
  display: flex;
  align-items: center;
  cursor: pointer;
  flex: 1;
}

.node-content > .el-icon {
  margin-right: 8px;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden;
}

.action-icon {
  font-size: 16px;
  color: var(--gray-5);
  cursor: pointer;
  margin-left: 8px;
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
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--font-size-xsmall);
  padding-left: 8px;
  text-align: left;
  display: flex;
  align-items: center;
}

.chat-icon {
  margin-right: 8px;
  font-size: 16px;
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
  padding-right: 4px;
  padding-left: 4px;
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
</style>
