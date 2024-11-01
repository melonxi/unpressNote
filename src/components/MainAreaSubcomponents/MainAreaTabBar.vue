<template>
  <div class="toolbar main-area-toolbar">
    <div class="left-button">
      <el-tooltip 
        :content="showSidebar ? '隐藏侧边栏' : '显示侧边栏'" 
        placement="bottom"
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
          v-for="note in openNotes" 
          :key="note.id"  
          :label="note.title"  
          :name="note.id ? note.id.toString() : ''" 
        >
          <template #label>
            <el-tooltip :content="notePathMap[note.id]" placement="bottom">
              <span>{{ note.title }}</span>
            </el-tooltip>
          </template>
        </el-tab-pane>
      </el-tabs>
      <div class="tab-actions">
        <el-tooltip content="新建笔记" placement="bottom">
          <el-button @click="createRootNote" circle>
            <newlybuild theme="outline"/>
          </el-button>
        </el-tooltip>
        <el-dropdown @command="handleCommand">
          <el-button circle>
            <more-one theme="outline"/>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="closeAll">关闭所有笔记</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>

    <div class="right-button">
      <el-tooltip content="搜索笔记" placement="bottom">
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
            <el-dropdown-item command="current" :disabled="!currentNoteId">为当前文档生成向量</el-dropdown-item>
            <el-dropdown-item command="all">为所有文档生成向量</el-dropdown-item>
            <el-dropdown-item command="update" :disabled="!currentNoteId">更新当前文档向量</el-dropdown-item>
            <el-dropdown-item command="remove" :disabled="!currentNoteId">删除当前文档向量</el-dropdown-item>
            <el-dropdown-item command="summarizeNote" :disabled="!currentNoteId">为当前文档总结生成向量</el-dropdown-item>
            <el-dropdown-item command="summarizeChat" :disabled="!currentDocChatId">为当前对话总结生成向量</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <el-tooltip content="问文档" placement="bottom">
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
import { ExpandLeft, ExpandRight, MoreOne, Newlybuild, DocDetail, Brain, DataAll, Search } from '@icon-park/vue-next'
import { ElMessageBox, ElMessage } from 'element-plus'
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
  togglePluginBar()
  if (!showPluginBar.value) {
    // If the plugin bar is being opened, switch to AI Area
    switchPlugin('aiArea')
  }
}

const pluginTooltipContent = computed(() => {
  return currentPlugin.value === 'aiArea' ? '切换到笔记信息' : '切换到AI助手'
})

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

const currentDocChatId = computed(() => docChatStore.currentDocChatId)

// 将 currentNoteId 定义为计算属性
const currentNoteId = computed(() => noteStore.currentNoteId)

const handleVectorCommand = async (command) => {
  try {
    await globalStore.initializeVectorStores();
    
    switch (command) {
      case 'current':
        if (currentNoteId.value) {
          await generateVectorForCurrentNote();
        } else {
          ElMessage.warning('请先选择一个文档');
        }
        break;
      case 'all':
        await generateVectorForAllNotes();
        break;
      case 'update':
        await updateVectorForCurrentNote();
        break;
      case 'remove':
        await removeVectorForCurrentNote();
        break;
      case 'summarizeNote':
        await summarizeAndVectorizeNote();
        break;
      case 'summarizeChat':
        await summarizeAndVectorizeChat();
        break;
    }
  } catch (error) {
    ElMessage.error(`操作失败: ${error.message}`);
  }
}

const generateVectorForCurrentNote = async () => {
  if (currentNoteId.value) {
    await ragStore.addDocumentToVectorStore(currentNoteId.value);
    ElMessage.success('当前文档的向量已生成并添加到数据库');
  } else {
    ElMessage.warning('请先选择一个文档');
  }
}

const generateVectorForAllNotes = async () => {
  console.log('开始串行生成所有文档的向量');
  const noteIds = Object.keys(noteStore.noteTreeMap);
  for (const noteId of noteIds) {
    await ragStore.addDocumentToVectorStore(noteId);
  }
  ElMessage.success('所有文档的向量已生成并添加到数据库');
}

const updateVectorForCurrentNote = async () => {
  if (noteStore.currentNoteId) {
    await ragStore.updateDocumentInVectorStore(noteStore.currentNoteId);
    ElMessage.success('当前文档的向量已更新');
  } else {
    ElMessage.warning('请先选择一个文档');
  }
}

const removeVectorForCurrentNote = async () => {
  if (noteStore.currentNoteId) {
    await ragStore.removeDocumentFromVectorStore(noteStore.currentNoteId);
    ElMessage.success('当前文档的向量已删除');
  } else {
    ElMessage.warning('请先选择一个文档');
  }
}

const summarizeAndVectorizeNote = async () => {
  if (noteStore.currentNoteId) {
    const summary = await noteOverviewStore.getSummary(noteStore.currentNoteId);
    if (!summary) {
      // 从 noteContents 中获取笔记内容
      const noteContent = noteStore.noteContents[noteStore.currentNoteId];
      if (noteContent) {
        const generatedSummary = await noteOverviewStore.generateSummary(noteStore.currentNoteId, noteContent);
        await noteOverviewStore.addOrUpdateSummary(noteStore.currentNoteId, generatedSummary);
      } else {
        ElMessage.warning('无法获取笔记内容');
        return;
      }
    }
    await window.electronAPI.addNoteToVectorStore(noteStore.currentNoteId, summary);
    ElMessage.success('当前文档的总结已生成向量并添加到数据库');
  } else {
    ElMessage.warning('请先选择一个文档');
  }
}

const summarizeAndVectorizeChat = async () => {
  if (currentDocChatId.value) {
    const currentChat = docChatStore.currentDocChat;
    if (currentChat) {
      let summary = currentChat.summary;
      if (!summary) {
        summary = await docChatStore.generateDocChatSummary(currentChat.messages);
        await docChatStore.summarizeAndUpdateDocChat(currentDocChatId.value);
      }
      await window.electronAPI.addChatToVectorStore(currentDocChatId.value, summary);
      ElMessage.success('当前对话的总结已生成向量并添加到数据库');
    } else {
      ElMessage.warning('无法获取当前对话');
    }
  } else {
    ElMessage.warning('请先选择一个对话');
  }
}

// Remove or comment out the following functions as they're no longer needed:
// switchToNoteInfo
// switchToAIChat
// switchToDocChat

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
  display: flex;
  align-items: center;
  gap: 8px;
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

.vector-dropdown {
  margin-left: 8px;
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
</style>


