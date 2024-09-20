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
    <el-button @click="createNewNote" type="primary" icon="el-icon-plus">
      New Note
    </el-button>
  </div>
</template>

<script setup>
import { ref, watch, computed } from 'vue'
import { useNoteStore } from '../../store'
import { useRouter } from 'vue-router'
import { Plus } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const router = useRouter()

const activeTab = ref(null)

const openNotes = computed(() => noteStore.openNotes)

const getTabLabel = (note) => {
  const parentNote = noteStore.notes.find(n => n.id === note.parent_id)
  return parentNote ? `${parentNote.title} > ${note.title}` : note.title
}

watch(() => openNotes.value, (newOpenNotes) => {
  if (newOpenNotes.length > 0 && !activeTab.value) {
    activeTab.value = newOpenNotes[0].id ? newOpenNotes[0].id.toString() : ''
    router.push(`/note/${activeTab.value}`)
  } else if (newOpenNotes.length === 0) {
    activeTab.value = null
    router.push('/')
  }
}, { immediate: true, deep: true })

const removeTab = async (targetName) => {
  const targetIndex = openNotes.value.findIndex(note => note.id === parseInt(targetName));
  if (targetIndex !== -1) {
    await noteStore.closeNote(parseInt(targetName));
    if (activeTab.value === targetName) {
      let nextTab;
      if (targetIndex < openNotes.value.length) {
        nextTab = openNotes.value[targetIndex];
      } else if (targetIndex > 0) {
        nextTab = openNotes.value[targetIndex - 1];
      }
      if (nextTab) {
        activeTab.value = nextTab.id ? nextTab.id.toString() : '';
        router.push(`/note/${nextTab.id}`);
      } else {
        activeTab.value = null;
        router.push('/');
      }
    }
  }
}

const switchTab = (tab) => {
  router.push(`/note/${tab.props.name}`)
}

const createNewNote = async () => {
  try {
    const newNote = {
      title: 'New Note',
      content: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    const addedNote = await noteStore.addNote(newNote)
    noteStore.openNote(addedNote)
    router.push(`/note/${addedNote.id}`)
  } catch (error) {
    console.error('Error creating new note:', error)
  }
}

watch(() => [openNotes.value, activeTab.value], ([newOpenNotes, newActiveTab]) => {
  console.log('Component updated - openNotes:', newOpenNotes, 'activeTab:', newActiveTab)
}, { deep: true })
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: 100%;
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
}

.el-button {
  flex-shrink: 0;
}
</style>
