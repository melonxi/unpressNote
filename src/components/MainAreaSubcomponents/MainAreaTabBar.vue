<template>
  <div class="toolbar main-area-toolbar">
    <div class="left-button">
      <el-tooltip 
        :content="showSidebar ? '隐藏侧边栏' : '显示侧边栏'" 
        placement="bottom"
        :hide-after="0"
        :show-after="100"
        :show-arrow="false"
      >
        <el-button 
          @click="toggleSidebar" 
          :icon="showSidebar ? ExpandRight : ExpandLeft" 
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
          v-for="note in visibleNotes" 
          :key="note.id"  
          :label="note.title"  
          :name="note.id ? note.id.toString() : ''" 
        >
          <template #label>
            <el-tooltip 
              :content="notePathMap[note.id]" 
              placement="bottom"
              :hide-after="0"
              :show-after="100"
              :show-arrow="false"
            >
              <span class="truncated-title">{{ note.title }}</span>
            </el-tooltip>
          </template>
        </el-tab-pane>
      </el-tabs>
      <div class="tab-actions">
        <el-dropdown @command="handleCommand" trigger="click">
          <el-button circle>
            <more-one theme="outline"/>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="createNote">
                <div class="menu-item">
                  <newlybuild theme="outline" />
                  <span>新建笔记</span>
                </div>
              </el-dropdown-item>
              
              <!-- Only show notes section if there are open notes -->
              <template v-if="openNotes.length > 0">
                <el-dropdown-item 
                  v-for="note in openNotes" 
                  :key="note.id" 
                  :command="['switchTo', note.id]"
                  :class="{ 'is-active': note.id === currentNoteId }"
                >
                  <div class="tab-item">
                    <el-tooltip 
                      :content="notePathMap[note.id]" 
                      placement="left"
                      :hide-after="0"
                      :show-after="100"
                      :show-arrow="false"
                    >
                      <span class="note-title">{{ note.title }}</span>
                    </el-tooltip>
                    <el-icon 
                      class="close-icon" 
                      @click.stop="removeTab(note.id)"
                    >
                      <Close />
                    </el-icon>
                  </div>
                </el-dropdown-item>
                <el-dropdown-item command="closeOthers">关闭其他笔记</el-dropdown-item>
                <el-dropdown-item command="closeAll">关闭所有笔记</el-dropdown-item>
              </template>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>

    <div class="right-button">
      <el-tooltip 
        content="搜索笔记" 
        placement="bottom"
        :hide-after="0"
        :show-after="100"
        :show-arrow="false"
      >
        <el-button @click="toggleSearch" circle>
          <search theme="outline"/>
        </el-button>
      </el-tooltip>

      <el-dropdown @command="handleVectorCommand" class="vector-dropdown">
        <el-button circle>
          <data-all theme="outline"/>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="deleteRagIndex">删除RAG向量索引</el-dropdown-item>
            <el-dropdown-item command="deleteNoteIndex">删除笔记向量索引</el-dropdown-item>
            <el-dropdown-item command="deleteChatIndex">删除对话向量索引</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <el-tooltip 
        content="问文档" 
        placement="bottom"
        :hide-after="0"
        :show-after="100"
        :show-arrow="false"
      >
        <el-button 
          @click="toggleDocChat"
          :class="{ 'is-active': showPluginBar }"
          circle
        >
          <brain theme="outline" />
        </el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { computed, inject, ref } from 'vue'
import { useNoteStore, useAIStore, useNoteOverviewStore, useRagStore, useGlobalStore, useDocChatStore } from '@/store'
import { useRouter } from 'vue-router'
import { ExpandLeft, ExpandRight, MoreOne, Newlybuild, Brain, DataAll, Search } from '@icon-park/vue-next'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Close } from '@element-plus/icons-vue'
import SearchAll from '../SearchAll.vue'

const noteStore = useNoteStore()
const aiStore = useAIStore()
const noteOverviewStore = useNoteOverviewStore()
const router = useRouter()
const ragStore = useRagStore()
const globalStore = useGlobalStore()
const docChatStore = useDocChatStore()

const openNotes = computed(() => {
  return (noteStore.openNotes || []).map(note => ({
    ...note,
    title: noteStore.noteTreeMap[note.id]?.title || note.title
  }))
})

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

const createRootNote = async () => {
  try {
    const createdNoteId = await noteStore.createNote('0',"根笔记") 
    noteStore.openNoteById(createdNoteId)
    router.push(`/note/${createdNoteId}`)
  } catch (error) {
    console.error('Failed to add root note:', error)
  }
}

const showSidebar = inject('showSidebar')
const showPluginBar = inject('showPluginBar')
const toggleSidebar = inject('toggleSidebar')
const togglePluginBar = inject('togglePluginBar')
const switchPlugin = inject('switchPlugin') // Add this line to inject switchPlugin

// New function to toggle doc chat
const toggleDocChat = () => {
  if (!showPluginBar.value) {
    // 如果插件栏是关闭的，则打开它并切换到 AI 区域
    togglePluginBar()
    switchPlugin('aiArea')
  } else {
    // 如果插件栏已经打开，则关闭它
    togglePluginBar()
  }
}

const pluginTooltipContent = computed(() => {
  return currentPlugin.value === 'aiArea' ? '切换到笔记信息' : '切换到AI助手'
})

const noteOverviewTooltipContent = computed(() => {
  return noteStore.currentNoteId ? '笔记概览' : '请先打开一个笔记'
})

const handleCommand = async (command) => {
  if (Array.isArray(command)) {
    const [action, noteId] = command
    if (action === 'switchTo') {
      noteStore.setCurrentNote(noteId)
      router.push(`/note/${noteId}`)
    }
  } else {
    switch (command) {
      case 'closeAll':
        try {
          await ElMessageBox.confirm('确定要闭所有打开的笔记吗？', '确认', {
            confirmButtonText: '确定',
            cancelButtonText: '取消',
            type: 'warning'
          })
          await noteStore.closeAllNotes()
          router.push('/')
        } catch (error) {
          // User canceled the operation
        }
        break
      case 'createNote':
        try {
          const createdNoteId = await noteStore.createNote('0', "根笔记")
          noteStore.openNoteById(createdNoteId)
          router.push(`/note/${createdNoteId}`)
        } catch (error) {
          console.error('Failed to add root note:', error)
        }
        break
      case 'closeOthers':
        const currentId = noteStore.currentNoteId
        if (currentId) {
          const otherNotes = openNotes.value.filter(note => note.id !== currentId)
          otherNotes.forEach(note => noteStore.closeNote(note.id))
        }
        break
    }
  }
}

const currentDocChatId = computed(() => docChatStore.currentDocChatId)

// 将 currentNoteId 定义为计算属性
const currentNoteId = computed(() => noteStore.currentNoteId)

const handleVectorCommand = async (command) => {
  try {
    switch (command) {
      case 'deleteRagIndex':
        await window.electronAPI.deleteSavedRagIndex();
        ElMessage.success('RAG向量索引已删除');
        break;
      case 'deleteNoteIndex':
        await window.electronAPI.deleteSavedNoteIndex();
        ElMessage.success('笔记向量索引已删除');
        break;
      case 'deleteChatIndex':
        await window.electronAPI.deleteSavedChatIndex();
        ElMessage.success('对话向量索引已删除');
        break;
    }
  } catch (error) {
    ElMessage.error(`操作失败: ${error.message}`);
  }
}

// Remove these unused functions:
// - generateVectorForCurrentNote
// - generateVectorForAllNotes
// - updateVectorForCurrentNote
// - removeVectorForCurrentNote
// - summarizeAndVectorizeNote
// - summarizeAndVectorizeChat

// Add this new computed property
const notePathMap = computed(() => {
  const pathMap = {}
  
  const buildNotePath = (noteId) => {
    const path = []
    let currentNote = noteStore.noteTreeMap[noteId]
    
    // 如果笔记不存在或在垃圾箱中，返回空路径
    if (!currentNote || currentNote.is_trash) {
      return null
    }
    
    // 从当前笔记往上遍历构建路径
    while (currentNote) {
      // 如果遇到已在垃圾箱中的父笔记，中断路径构建
      if (currentNote.is_trash) {
        return null
      }
      path.unshift(currentNote.title)
      
      // 如果是根笔记（parent_id 为 0 或 '0'），结束遍历
      if (currentNote.parent_id === '0' || currentNote.parent_id === 0) {
        break
      }
      
      currentNote = noteStore.noteTreeMap[currentNote.parent_id]
      // 如果父笔记不存在，中断路径构建
      if (!currentNote) {
        return null
      }
    }
    
    return path.join(' > ')
  }
  
  // 为每个打开的笔记构建路径
  openNotes.value.forEach(note => {
    const path = buildNotePath(note.id)
    if (path) {
      pathMap[note.id] = path
    } else {
      // 如果笔记在垃圾箱中或路径无效，显示特殊标记
      pathMap[note.id] = '(已删除)'
    }
  })
  
  return pathMap
})

const toggleSearch = inject('toggleSearch')

const MAX_VISIBLE_TABS = 5

const visibleNotes = computed(() => {
  return openNotes.value.slice(0, MAX_VISIBLE_TABS)
})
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
  padding-left: 16px;
  padding-right: 8px;
  flex-shrink: 0;
}

.right-button {
  position: static; /* Change from absolute to static */
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 8px;
  padding-right: 16px;
  border-left: 1px solid var(--gray-3);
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


/* 添加新的样式 */

.tab-actions {
  display: flex;
  align-items: center;
  padding-left: 8px;
  padding-right: 8px;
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

/* Add this new style */
.right-button .el-dropdown {
  display: inline-block;
}

/* 添加新的样式以调整图标大小 */
:deep(.i-icon) {
  font-size: 16px;
}

:deep(.el-dropdown-menu__item .i-icon) {
  margin-right: 5px;
  font-size: 16px;
  vertical-align: middle;
}

/* Add these new styles */
:deep(.el-dropdown-menu__item.is-active) {
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

:deep(.el-dropdown-menu__item.is-active:hover) {
  background-color: var(--el-color-primary-light-8);
}


.right-button .el-button {
  width: 32px;
  height: 32px;
  padding: 6px;
}

:deep(.i-icon) {
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tab-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.note-title {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 16em; /* Limit width to 16 characters */
}

.close-icon {
  font-size: 14px;
  opacity: 0.6;
  cursor: pointer;
  margin-left: 8px;
}

.close-icon:hover {
  opacity: 1;
  color: var(--el-color-danger);
}

:deep(.el-dropdown-menu__item) {
  padding: 8px 16px;
  min-width: 240px;
}

:deep(.el-dropdown-menu__item.is-active) {
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

:deep(.el-dropdown-menu__item.is-divided) {
  margin: 4px 0;
  padding: 0;
  height: 1px;
  background-color: var(--el-border-color-lighter);
}

:deep(.el-dropdown-menu__item.is-disabled) {
  cursor: default;
  padding: 0;
}

.tab-actions {
  margin-left: 8px;
}

:deep(.i-icon) {
  font-size: 16px;
}

.truncated-title {
  display: inline-block;
  max-width: 8em; /* 设置为8个字符的宽度 */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:deep(.el-popper.el-tooltip__popper .el-popper__arrow) {
  display: none !important;
}
</style>


