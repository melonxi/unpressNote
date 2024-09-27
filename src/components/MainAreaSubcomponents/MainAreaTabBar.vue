<template>
  <div class="toolbar main-area-toolbar">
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
    <div class="toolbar-buttons button-group">
      <el-tooltip content="新建笔记" placement="bottom">
        <el-button @click="createNewNote" :icon="Plus" circle></el-button>
      </el-tooltip>
      <el-tooltip :content="showSidebar ? '隐藏侧边栏' : '显示侧边栏'" placement="bottom">
        <el-button 
          @click="toggleSidebar" 
          :icon="showSidebar ? Fold : Expand" 
          :class="{ 'is-active': showSidebar }"
          circle
        ></el-button>
      </el-tooltip>
      <el-tooltip :content="showAIBar ? '隐藏AI助手' : '显示AI助手'" placement="bottom">
        <el-button 
          @click="toggleAIBar" 
          :icon="Cpu"
          :class="{ 'is-active': showAIBar }"
          circle
        ></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { computed, inject, ref } from 'vue'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { Plus, Fold, Expand, Cpu } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const router = useRouter()
const noteHeaderHeight = inject('noteHeaderHeight')

const openNotes = computed(() => noteStore.openNotes || [])

const getTabLabel = (note) => {
  if (!note) return 'Untitled'
  const parentNote = noteStore.noteTreeMap[note.parent_id]
  return parentNote ? `${parentNote.title} > ${note.title}` : note.title
}

const activeTab = computed({
  get: () => noteStore.currentNoteId,
  set: (value) => noteStore.setCurrentNote(value)
})

const removeTab = async (targetName) => {
  const targetIndex = openNotes.value.findIndex(note => note.id === parseInt(targetName));
  if (targetIndex !== -1) {
    await noteStore.closeNote(parseInt(targetName));

    const newOpenNotes = openNotes.value;

    if (activeTab.value === targetName) {
      let nextTab;
      if (targetIndex < newOpenNotes.length) {
        nextTab = newOpenNotes[targetIndex];
      } else if (targetIndex > 0) {
        nextTab = newOpenNotes[targetIndex - 1];
      }
      if (nextTab) {
        noteStore.setCurrentNote(nextTab.id.toString());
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
    const newNote = {
      title: 'New Note',
      content: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      parent_id: 0,
    }
    const addedNote = await noteStore.addNote(newNote)
    noteStore.openNote(addedNote)
    noteStore.setCurrentNote(addedNote.id.toString())
    router.push(`/note/${addedNote.id}`)
  } catch (error) {
    console.error('Error creating new note:', error)
  }
}

const showSidebar = inject('showSidebar')
const showAIBar = inject('showAIBar')
const toggleSidebar = inject('toggleSidebar')
const toggleAIBar = inject('toggleAIBar')

const isToggling = ref(false)

const handleToggleSidebar = () => {
  if (isToggling.value) return
  isToggling.value = true
  toggleSidebar()
  setTimeout(() => {
    isToggling.value = false
  }, 300) // 与动画持续时间相匹配
}

const handleToggleAIBar = () => {
  if (isToggling.value) return
  isToggling.value = true
  toggleAIBar()
  setTimeout(() => {
    isToggling.value = false
  }, 300) // 与动画持续时间相匹配
}

</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: v-bind(noteHeaderHeight);
  padding: 0 10px;
  
  border-bottom: none;
}

.tab-bar {
  flex-grow: 1;
  margin-right: 16px;
  margin-left: 8px; 
  
  display: flex;
  align-items: center;
}

:deep(.el-tabs__header) {
  margin: 0;
  padding: 0;
}

:deep(.el-tabs__nav-wrap) {
  margin-bottom: 0;
}

:deep(.el-tabs__nav) {
  border: none;
  padding: 0;
  display: flex; /* 确保标签紧密排列 */
}

:deep(.el-tabs__item) {
  height: 100%;
  line-height: normal;
  display: flex;
  align-items: center;
  padding: 0 16px;
  box-sizing: border-box;
  transition: background-color 0.3s, color 0.3s, border-bottom 0.3s;
  border: none;
  border-bottom: 1px solid var(--primary-color); /* 默认下边框 */
  margin: 0;
  border-radius: 0; /* 添加这一行来确保每个标签页也是直角的 */
}

:deep(.el-tabs__item:hover),
:deep(.el-tabs__item.is-active) {
  border-bottom: none; /* 移除悬停和激活状态的下边框 */
}

:deep(.el-tabs__item:hover) {
  background-color: var(--primary-light);
  color: var(--text-primary);
}

:deep(.el-tabs__item.is-active) {
  background-color: var(--primary-color);
  color: var(--text-inverted);
}

/* 确保激活的按钮样式与标签一致 */
:deep(.el-button.is-active) {
  background-color: var(--primary-color);
  color: var(--text-inverted);
  border-color: var(--primary-color);
}

:deep(.el-tabs__nav-wrap::after) {
  display: none;
}

:deep(.el-tabs__item .el-icon-close) {
  right: 5px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 12px;
}

/* 确保标签内容垂直居中 */
:deep(.el-tabs__item) {
  display: flex;
  align-items: center;
}

/* ... 其他现有样式 ... */

:deep(.el-tabs__header.is-top) {
  margin: 0;
  padding: 8px;
  border-bottom: none;
  height: 100%;
}

:deep(.el-tabs__nav.is-top) {
  border-bottom: 1px solid var(--primary-color);
  border-top: 1px solid var(--primary-color);
  border-left: 1px solid var(--primary-color);
  border-right: 1px solid var(--primary-color);
  height: 100%;
  border-radius: 0; /* 添加这一行来移除圆角 */
}

:deep(.el-tabs__nav-wrap.is-top) {
  margin-bottom: 0;
  height: 100%;
}

:deep(.el-tabs__nav-scroll) {
  height: 100%;
}

.tab-bar {
  height: 100%;
}

:deep(.el-tabs__header) {
  height: 100%;
}

:deep(.el-tabs__item) {
  height: 100%;
  line-height: normal;
  display: flex;
  align-items: center;
  padding: 0 16px;
  box-sizing: border-box;
  transition: background-color 0.3s, color 0.3s;
}

/* 确保没有额外的边距和内边距 */
:deep(.el-tabs) {
  height: 100%;
}

/* 移除可能的底部边框 */
:deep(.el-tabs__nav-wrap::after) {
  display: none;
}

</style>