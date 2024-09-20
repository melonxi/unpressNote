<template>
  <div class="tab-bar-container">
    <el-tabs
      v-model="activeTab"
      type="card"
      closable
      @tab-remove="removeTab"
      @tab-click="switchTab"
    >
      <el-tab-pane
        v-for="note in openNotes"
        :key="note.id"
        :label="note.title"
        :name="note.id ? note.id.toString() : ''"
      >
      </el-tab-pane>
    </el-tabs>
    <el-button class="add-tab-button" @click="createNewNote">
      <el-icon><Plus /></el-icon>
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

// Make openNotes reactive
const openNotes = computed(() => noteStore.openNotes)

watch(() => openNotes.value, (newOpenNotes) => {
  console.log('openNotes changed:', newOpenNotes)
  if (newOpenNotes.length > 0 && !activeTab.value) {
    activeTab.value = newOpenNotes[0].id ? newOpenNotes[0].id.toString() : ''
    router.push(`/note/${activeTab.value}`)
  } else if (newOpenNotes.length === 0) {
    activeTab.value = null
    router.push('/')
  }
}, { immediate: true, deep: true })

const removeTab = async (targetName) => {
  console.log('Removing tab:', targetName)
  const targetIndex = openNotes.value.findIndex(note => note.id === parseInt(targetName));
  if (targetIndex !== -1) {
    await noteStore.closeNote(parseInt(targetName));
    console.log('Removed tab with ID:', targetName);
    console.log('Current openNotes:', openNotes.value);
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
        console.log('Switched to next tab with ID:', nextTab.id);
      } else {
        activeTab.value = null;
        router.push('/');
        console.log('No more tabs, switched to home');
      }
    }
  }
}

const switchTab = (tab) => {
  console.log('Switching to tab:', tab.props.name)
  router.push(`/note/${tab.props.name}`)
}

const createNewNote = async () => {
  try {
    const newNote = {
      title: '新笔记',
      content: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    const addedNote = await noteStore.addNote(newNote)
    noteStore.openNote(addedNote)
    router.push(`/note/${addedNote.id}`)
  } catch (error) {
    console.error('Error creating new note:', error)
    // Handle error (e.g., show error message to user)
  }
}

// Log when component updates
watch(() => [openNotes.value, activeTab.value], ([newOpenNotes, newActiveTab]) => {
  console.log('Component updated - openNotes:', newOpenNotes, 'activeTab:', newActiveTab)
}, { deep: true })
</script>

<style scoped>
.tab-bar-container {
  display: flex;
  align-items: center;
}

.el-tabs {
  flex-grow: 1;
}

.add-tab-button {
  margin-left: 10px;
}
</style>