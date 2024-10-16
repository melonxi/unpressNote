<template>
  <div class="toolbar main-area-toolbar">
    <div class="left-button">
      <el-tooltip 
        :content="showSidebar ? '隐藏侧边栏' : '显示侧边栏'" 
        placement="bottom"
      >
        <el-button 
          @click="toggleSidebar" 
          :icon="showSidebar ? Fold : Expand" 
          :class="{ 'is-active': showSidebar }"
          circle
        ></el-button>
      </el-tooltip>
    </div>

    <div class="tab-bar-container">
      <el-tabs
        v-model="activeTab"  
        type="card" 
        closable  
        @tab-remove="removeTab" 
        @tab-click="switchTab"  
        class="tab-bar"  
      >
        <el-tab-pane
          v-for="note in openNotes" 
          :key="note.id"  
          :label="getTabLabel(note)"  
          :name="note.id ? note.id.toString() : ''" 
        >
        </el-tab-pane>
      </el-tabs>
      <div class="tab-actions">
        <el-tooltip content="新建笔记" placement="bottom">
          <el-button @click="createNewNote" :icon="Plus" circle></el-button>
        </el-tooltip>
        <el-tooltip content="笔记信息" placement="bottom">
          <el-button 
            @click="switchToNoteInfo" 
            :icon="Document" 
            :class="{ 'is-active': currentPlugin === 'noteInfArea' }"
            circle
          ></el-button>
        </el-tooltip>
        <el-tooltip content="问AI" placement="bottom">
          <el-button 
            @click="switchToAIChat" 
            :icon="ChatLineRound" 
            :class="{ 'is-active': currentPlugin === 'aiArea' && aiStore.activeTab === 'aiChat' }"
            circle
          ></el-button>
        </el-tooltip>
        <el-tooltip content="问文档" placement="bottom">
          <el-button 
            @click="switchToDocChat" 
            :icon="Files" 
            :class="{ 'is-active': currentPlugin === 'aiArea' && aiStore.activeTab === 'docChat' }"
            circle
          ></el-button>
        </el-tooltip>
        <el-dropdown @command="handleCommand">
          <el-button :icon="MoreFilled" circle></el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="closeAll">关闭所有笔记</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>

    <div class="right-button">
      <el-tooltip 
        :content="showPluginBar ? '隐藏插件栏' : '显示插件栏'" 
        placement="bottom"
      >
        <el-button 
          @click="togglePluginBar" 
          :icon="showPluginBar ? Fold : Expand"
          :class="{ 'is-active': showPluginBar }"
          circle
        ></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { computed, inject, ref } from 'vue'
import { useNoteStore, useAIStore, useNoteOverviewStore } from '@/store'
import { useRouter } from 'vue-router'
import { Plus, Fold, Expand, MoreFilled, Document, ChatLineRound, Files } from '@element-plus/icons-vue'
import { ElMessageBox } from 'element-plus'

const noteStore = useNoteStore()
const aiStore = useAIStore()
const noteOverviewStore = useNoteOverviewStore()
const router = useRouter()

const openNotes = computed(() => noteStore.openNotes || [])

const getTabLabel = (note) => {
  if (!note) return 'Untitled'
  const currentNote = noteStore.noteTreeMap[note.id]
  const parentNote = noteStore.noteTreeMap[currentNote.parent_id]
  return parentNote ? `${parentNote.title} > ${currentNote.title}` : currentNote.title
}

const activeTab = computed({
  get: () => noteStore.currentNoteId,
  set: (value) => noteStore.setCurrentNote(value)
})

const removeTab = async (targetName) => {
  const targetIndex = openNotes.value.findIndex(note => note.id === targetName);
  if (targetIndex !== -1) {
    await noteStore.closeNote(targetName);

    const newOpenNotes = openNotes.value;

    if (activeTab.value === targetName) {
      let nextTab;
      if (targetIndex < newOpenNotes.length) {
        nextTab = newOpenNotes[targetIndex];
      } else if (targetIndex > 0) {
        nextTab = newOpenNotes[targetIndex - 1];
      }
      if (nextTab) {
        noteStore.setCurrentNote(nextTab.id);
        router.push(`/note/${nextTab.id}`);
      } else {
        noteStore.setCurrentNote(null);
        router.push('/');
      }
    }
  }
}

const switchTab = async (tab) => {
  const tabId = tab.props.name
  if (noteStore.currentNoteId !== tabId) {
    noteStore.setCurrentNote(tabId)
    router.push(`/note/${tabId}`)
  }
}

const createNewNote = async () => {
  try {
    const createdNote = await noteStore.createNote('0', 'New Note') // 使用字符串 '0' 作为根笔记的父ID
    router.push(`/note/${createdNote.id}`)
  } catch (error) {
    // Error is already handled in the store
  }
}

const showSidebar = inject('showSidebar')
const showPluginBar = inject('showPluginBar')
const showAiHistory = inject('showAiHistory')
const toggleSidebar = inject('toggleSidebar')
const togglePluginBar = inject('togglePluginBar')

const currentPlugin = inject('currentPlugin')
const switchPlugin = inject('switchPlugin')

const pluginTooltipContent = computed(() => {
  return currentPlugin.value === 'aiArea' ? '切换到笔记信息' : '切换到AI助手'
})

const switchToNoteInfo = () => {
  if (!showPluginBar.value) {
    togglePluginBar()
  }
  switchPlugin('noteInfArea')
}

const switchToAIAssistant = () => {
  if (!showPluginBar.value) {
    togglePluginBar()
  }
  switchPlugin('aiArea')
}

const noteOverviewTooltipContent = computed(() => {
  return noteStore.currentNoteId ? '笔记概览' : '请先打开一个笔记'
})

const handleCommand = async (command) => {
  if (command === 'closeAll') {
    try {
      await ElMessageBox.confirm('确定要关闭所有打开的笔记吗？', '确认', {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      })
      await noteStore.closeAllNotes()
      router.push('/')
    } catch (error) {
      // User canceled the operation
    }
  }
}

const switchToAIChat = () => {
  if (!showPluginBar.value) {
    togglePluginBar()
  }
  aiStore.setActiveTab('aiChat')
  switchPlugin('aiArea')
}

const switchToDocChat = () => {
  if (!showPluginBar.value) {
    togglePluginBar()
  }
  aiStore.setActiveTab('docChat')
  switchPlugin('aiArea')
}

// Remove these functions as they are no longer needed
// const logTooltipShow = (tooltipName) => {
//   console.log(`Tooltip ${tooltipName} shown at ${new Date().toISOString()}`)
// }

// const logTooltipHide = (tooltipName) => {
//   console.log(`Tooltip ${tooltipName} hidden at ${new Date().toISOString()}`)
// }

// Remove the handleToggleSidebar and handleToggleAiArea functions
// as we're now directly using the injected toggle functions
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: 100%;
  width: 100%;
  
  position: relative;
}

.left-button {
  position: static; /* Change from absolute to static */
  margin-right: 16px; /* Add margin to separate from tabs */
  flex-shrink: 0;
}

.right-button {
  position: static; /* Change from absolute to static */
  margin-left: 16px; /* Add margin to separate from tabs */
  flex-shrink: 0;
}

.tab-bar-container {
  flex-grow: 1;
  flex-shrink: 1;
  min-width: 0;
  overflow-x: auto;
  margin: 0; /* Remove margin */
  display: flex;
  align-items: center;
}

.tab-bar {
  flex-grow: 1;
  overflow-x: auto;
}

.new-note-button {
  flex-shrink: 0;
  margin-left: 8px;
}

:deep(.el-tabs__header) {
  margin: 0;
  border: none;
}

:deep(.el-tabs__nav-wrap::after) {
  display: none;
}

:deep(.el-tabs__nav) {
  border: none;
}

:deep(.el-tabs__nav.is-top) {
  border: none;
}

:deep(.el-tabs__item) {
  height: 32px;
  line-height: 32px;
  padding: 8px 12px;
  border: none;
  background-color: transparent;
  color: var(--gray-5);
  transition: all 0.3s;
  border-radius: 4px;
  margin-right: 4px;
  font-size: 14px;
  display: flex;
  align-items: center;
}

:deep(.el-tabs__item.is-active) {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

:deep(.el-tabs__item:hover) {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

:deep(.el-icon-close) {
  width: 14px;
  height: 14px;
  font-size: 12px;
  line-height: 14px;
  border-radius: 50%;
  transition: all 0.3s;
  vertical-align: middle;
  margin-left: 4px;
  opacity: 0;
  display: none;
}

:deep(.el-tabs__item:hover .el-icon-close) {
  opacity: 1;
  display: inline-block;
}

:deep(.el-tabs__nav-wrap) {
  padding-bottom: 0;
}

:deep(.el-tabs__nav-prev),
:deep(.el-tabs__nav-next) {
  line-height: 35px;
}

:deep(.el-tabs__nav-prev i),
:deep(.el-tabs__nav-next i) {
  font-size: 12px;
}

.left-button,
.right-button {
  position: static;
  margin: 0 16px;
  flex-shrink: 0;
}

/* 添加新的样式 */

.tab-actions {
  display: flex;
  align-items: center;
  margin-left: 8px;
}

.tab-actions .el-button {
  margin-left: 8px;
}

.el-button.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tab-actions .el-button.is-active {
  background-color: var(--el-color-primary);
  color: var(--el-color-white);
}

/* Remove styles related to ai-assistant-dropdown if they're no longer needed */
</style>
