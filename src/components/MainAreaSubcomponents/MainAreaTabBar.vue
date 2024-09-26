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
    <div class="toolbar-buttons">
      <el-button @click="createNewNote" type="primary" circle>
        <el-icon><Plus /></el-icon>
      </el-button>
      <el-button @click="toggleSidebar" :icon="showSidebar ? Fold : Expand" circle></el-button>
      <el-button @click="toggleAIBar" :class="{ 'ai-active': showAIBar }" circle>
        AI
      </el-button>
    </div>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { Plus, Fold, Expand } from '@element-plus/icons-vue'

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

</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: v-bind(noteHeaderHeight);
  padding: 0 10px;
  background-color: white; /* 修改这里 */
}

.tab-bar {
  flex-grow: 1;
  margin-right: 10px;
}

:deep(.el-tabs__header) {
  margin-bottom: 0;
  background-color: white; /* 添加这行 */
}

:deep(.el-tabs__item) {
  height: 32px;
  line-height: 32px;
  border-radius: var(--el-border-radius-base) var(--el-border-radius-base) 0 0;
  transition: all 0.3s;
  background-color: white; /* 添加这行 */
}

:deep(.el-tabs__item.is-active) {
  color: var(--el-color-primary);
  font-weight: bold;
}

:deep(.el-tabs__item:hover) {
  color: var(--el-color-primary);
}

:deep(.el-tabs__item .el-icon-close) {
  color: var(--el-text-color-secondary);
}

:deep(.el-tabs__item .el-icon-close:hover) {
  color: var(--el-color-primary);
}

.el-button {
  flex-shrink: 0;
  background-color: white; /* 修改这里 */
  border: 1px solid var(--el-border-color);
  padding: 8px;
  color: var(--el-text-color-regular);
  font-size: 14px;
  line-height: 1;
  height: 32px;
  width: 32px;
}

.el-button:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}

:deep(.el-button .el-icon) {
  font-size: 16px;
}

.toolbar-buttons {
  display: flex;
  gap: 8px;
}

.el-button.ai-active {
  background-color: var(--el-color-primary);
  color: white;
  border-color: var(--el-color-primary);
}

.el-button.ai-active:hover {
  background-color: var(--el-color-primary-light-3);
  border-color: var(--el-color-primary-light-3);
}

</style>