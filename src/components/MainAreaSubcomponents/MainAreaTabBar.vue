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
    <el-button @click="createNewNote" type="primary">
      <el-icon><Plus /></el-icon>
      New Note  
    </el-button>
  </div>
</template>

<script setup>
import { ref, watch, computed, inject } from 'vue'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { Plus } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const router = useRouter()
const activeTab = ref(null)
const noteHeaderHeight = inject('noteHeaderHeight')

const openNotes = computed(() => noteStore.openNotes || [])

const getTabLabel = (note) => {
  if (!note) return 'Untitled'
  const parentNote = noteStore.noteTreeMap[note.parent_id]
  return parentNote ? `${parentNote.title} > ${note.title}` : note.title
}

watch(() => noteStore.activeTab, (newActiveTab) => {
  activeTab.value = newActiveTab
  if (newActiveTab) {
    router.push(`/note/${newActiveTab}`)
  } else {
    router.push('/')
  }
}, { immediate: true })

watch(openNotes, (newOpenNotes) => {
  if (newOpenNotes.length > 0 && !activeTab.value) {
    const firstNote = newOpenNotes[0]
    if (firstNote && firstNote.id) {
      activeTab.value = firstNote.id.toString()
      router.push(`/note/${activeTab.value}`)
    }
  } else if (newOpenNotes.length === 0) {
    activeTab.value = null
    router.push('/')
  }
}, { immediate: true, deep: true })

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
        noteStore.setActiveTab(nextTab.id.toString());
        router.push(`/note/${nextTab.id}`);
      } else {
        noteStore.setActiveTab(null);
        router.push('/');
      }
    }
  }
}

const switchTab = async (tab) => {
  if (activeTab.value !== tab.props.name) {
    const currentNote = openNotes.value.find(note => note.id === parseInt(activeTab.value))
    if (currentNote) {
      await noteStore.updateNote(currentNote)
    }
    noteStore.setActiveTab(tab.props.name)
    router.push(`/note/${tab.props.name}`)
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
    noteStore.setActiveTab(addedNote.id.toString())
    router.push(`/note/${addedNote.id}`)
  } catch (error) {
    console.error('Error creating new note:', error)
  }
}

</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: v-bind(noteHeaderHeight);
}

.tab-bar {
  flex-grow: 1;
  margin-right: var(--padding);
}

:deep(.el-tabs__header) {
  margin-bottom: 0;
}

:deep(.el-tabs__item) {
  height: 32px;
  line-height: 32px;
  border-radius: var(--border-radius) var(--border-radius) 0 0;
}

:deep(.el-tabs__item.is-active) {
  background-color: var(--primary-color);
  color: var(--surface-color);
  font-weight: bold;
}

:deep(.el-tabs__item:hover) {
  color: var(--primary-color);
}

:deep(.el-tabs__item .el-icon-close) {
  color: var(--text-secondary);
}

:deep(.el-tabs__item.is-active .el-icon-close) {
  color: var(--surface-color);
}

:deep(.el-tabs__item .el-icon-close:hover) {
  background-color: rgba(255, 255, 255, 0.2);
  color: var(--surface-color);
}

.el-button {
  flex-shrink: 0;
}
</style>