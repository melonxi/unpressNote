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
    <el-tabs v-model="activeTab" class="demo-tabs" @tab-change="handleTabChange">
      <el-tab-pane label="Doc 概览" name="noteOverview">
        <div class="note-cards-container">
          <el-card
            v-for="note in notesWithChats"
            :key="note.id"
            class="note-card"
            @click="handleNoteCardClick(note)"
          >
            <h3>{{ note.title }}</h3>
            <p>聊天数量: {{ note.chatCount }}</p>
            <p>最新聊天: {{ note.latestChatTitle }}</p>
          </el-card>
        </div>
      </el-tab-pane>

      <el-tab-pane label="AI 聊天" name="aiChat">
        <el-tree
          ref="treeRef"
          class="ai-history-tree"
          :data="treeData"
          :props="defaultProps"
          :filter-node-method="filterNode"
          :expand-on-click-node="false"
          node-key="id"
          :current-node-key="aiStore.currentChatId?.toString()"
          @node-click="handleNodeClick"
          @current-change="handleCurrentChange"
          :show-checkbox="aiStore.isSelectionMode"
          @check="handleCheck"
          :default-checked-keys="aiStore.selectedChats"
        >
          <template #default="{ node, data }">
            <el-tooltip :content="data.title" placement="right" :show-after="500">
              <span class="chat-title">{{ data.title }}</span>
            </el-tooltip>
            <el-dropdown @command="(command) => handleCommand(command, data)">
              <span class="more-button">
                <el-icon><MoreFilled /></el-icon>
              </span>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="delete">
                    <el-icon><Delete /></el-icon>删除
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
        </el-tree>
      </el-tab-pane>
      <el-tab-pane label="Doc 聊天" name="docChat">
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
              <span class="chat-title">{{ data.title }}</span>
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
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
        </el-tree>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { Delete, MoreFilled, Search } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'

const props = defineProps({
  modelValue: {
    type: String,
    required: true
  }
})

const emit = defineEmits(['update:modelValue'])

const aiStore = useAIStore()
const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const filterText = ref('')
const treeRef = ref(null)
const docTreeRef = ref(null)
const router = useRouter()
const noteOverviewStore = useNoteOverviewStore()

const activeTab = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

const defaultProps = {
  children: 'children',
  label: 'title',
}

const treeData = computed(() => {
  return aiStore.chats.map(chat => ({
    id: chat.id,
    title: chat.title,
  }))
})

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data) => {
  if (aiStore.isSelectionMode) {
    treeRef.value.setChecked(data.id, !treeRef.value.getCheckedKeys().includes(data.id))
  } else {
    aiStore.setCurrentChat(data.id)
    // Remove this line:
    // docChatStore.setCurrentDocChat(null) // Reset doc chat when selecting AI chat
  }
}

const handleCurrentChange = (data) => {
  if (data) {
    aiStore.setCurrentChat(data.id)
  }
}

const handleCommand = async (command, data) => {
  if (command === 'delete') {
    await handleDeleteChat(data.id)
  }
}

const handleDeleteChat = async (chatId) => {
  try {
    await ElMessageBox.confirm(
      '确定要删除这个聊天记录吗？',
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await aiStore.deleteChat(chatId)
    ElMessage.success('聊天记录已删除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete chat:', error)
      ElMessage.error('删除聊天记录失败')
    }
  }
}

const handleCheck = (data, checked) => {
  aiStore.setSelectedChats(checked.checkedKeys)
}

const docTreeData = computed(() => {
  const currentNoteId = noteStore.currentNoteId
  return docChatStore.docChats
    .filter(chat => chat.noteId === currentNoteId)
    .map(chat => ({
      id: chat.id,
      title: chat.title,
    }))
})

const handleDocNodeClick = (data) => {
  docChatStore.setCurrentDocChat(data.id)
  // Remove this line:
  // aiStore.setCurrentChat(null) // Reset AI chat when selecting doc chat
}

const handleDocCommand = async (command, data) => {
  if (command === 'delete') {
    await handleDeleteDocChat(data.id)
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

watch(() => docChatStore.docChats, (newDocChats) => {
  if (activeTab.value === 'docChat' && newDocChats.length > 0) {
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
  if (aiStore.currentChatId) {
    treeRef.value?.setCurrentKey(aiStore.currentChatId.toString())
  }
  docChatStore.initializeDocChats()
})

const notesWithChats = computed(() => {
  const allNotes = Object.values(noteStore.noteTreeMap)
  return allNotes.filter(note => {
    const chats = docChatStore.docChats.filter(chat => chat.noteId === note.id)
    return chats.length > 0 && !note.is_trash
  }).map(note => {
    const chats = docChatStore.docChats.filter(chat => chat.noteId === note.id)
    return {
      id: note.id,
      title: note.title,
      chatCount: chats.length,
      latestChatTitle: chats[0]?.title || '无'
    }
  })
})

const handleNoteCardClick = (note) => {
  noteStore.setCurrentNote(note.id)
  noteOverviewStore.setCurrentNoteId(note.id)
  //aiStore.setActiveTab('noteOverview')
}

const handleDocCheck = (data, checked) => {
  docChatStore.setSelectedDocChats(checked.checkedKeys)
}

const handleTabChange = (tab) => {
  emit('update:modelValue', tab)
  // Add this code to update the current chat based on the active tab
  if (tab === 'aiChat' && aiStore.currentChatId) {
    nextTick(() => {
      treeRef.value?.setCurrentKey(aiStore.currentChatId.toString())
    })
  } else if (tab === 'docChat' && docChatStore.currentDocChatId) {
    nextTick(() => {
      docTreeRef.value?.setCurrentKey(docChatStore.currentDocChatId.toString())
    })
  }
}

watch(() => aiStore.selectedChats, (newSelectedChats) => {
  nextTick(() => {
    if (treeRef.value) {
      treeRef.value.setCheckedKeys(newSelectedChats)
    }
  })
})

watch(() => docChatStore.selectedDocChats, (newSelectedDocChats) => {
  nextTick(() => {
    if (docTreeRef.value) {
      docTreeRef.value.setCheckedKeys(newSelectedDocChats)
    }
  })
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
  text-align: center;
  display: flex;
  align-items: center;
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
  padding-left: 8px;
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

.note-cards-container {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 16px;
}

.note-card {
  width: calc(50% - 8px);
  cursor: pointer;
  transition: all 0.3s;
}

.note-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

@media (max-width: 768px) {
  .note-card {
    width: 100%;
  }
}
</style>