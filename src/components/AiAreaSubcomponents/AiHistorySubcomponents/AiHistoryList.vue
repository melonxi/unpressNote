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
          <el-tooltip :content="data.title" placement="right" :show-after="500">
            <span class="chat-title">
              <icon-communication theme="outline" class="chat-icon" />
              {{ data.title }}
            </span>
          </el-tooltip>
          <el-dropdown @command="(command) => handleDocCommand(command, data)">
            <span class="more-button">
              <el-icon><MoreFilled /></el-icon>
            </span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="delete">
                  <el-icon><Delete /></el-icon>删除
                </el-dropdown-item>
                <el-dropdown-item command="associate">
                  <el-icon><Plus /></el-icon>关联笔记
                </el-dropdown-item>
                <el-dropdown-item command="disassociate">
                  <el-icon><Minus /></el-icon>解除笔记关联
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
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
import { Delete, MoreFilled, Search, Plus, Minus } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Communication as IconCommunication } from '@icon-park/vue-next'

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
  if (command === 'delete') {
    await handleDeleteDocChat(data.id)
  } else if (command === 'associate') {
    await handleAssociateNote(data.id)
  } else if (command === 'disassociate') {
    await handleDisassociateNote(data.id)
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
    ElMessage.success('笔记已从聊天中解除关联')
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

onMounted(() => {
  docChatStore.initializeDocChats()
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
}

.ai-history-tree {
  background-color: transparent;
  padding: 16px;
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
  padding-right: 8px;
  padding-left: 4px !important;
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
