<template>
  <div class="sidebar-note-list">
    <el-input
      v-model="searchQuery"
      placeholder="Search notes"
      prefix-icon="el-icon-search"
    />
    <el-tree
      :data="filteredNotes"
      :props="defaultProps"
      @node-click="handleNodeClick"
    >
      <template #default="{ node, data }">
        <span class="custom-tree-node">
          <span>{{ node.label }}</span>
          <span>
            <el-button
              type="primary"
              size="small"
              @click.stop="() => removeNote(data)"
            >
              Delete
            </el-button>
          </span>
        </span>
      </template>
    </el-tree>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useNoteStore } from '../../store'
import { useRouter } from 'vue-router'

const noteStore = useNoteStore()
const router = useRouter()
const searchQuery = ref('')

const filteredNotes = computed(() => {
  return noteStore.notes.filter(note => 
    note.title.toLowerCase().includes(searchQuery.value.toLowerCase())
  )
})

const defaultProps = {
  children: 'children',
  label: 'title',
}

const handleNodeClick = (data) => {
  console.log('Clicked note:', data)
  noteStore.openNote(data)
  router.push(`/note/${data.id}`)
}

const removeNote = (note) => {
  console.log('Removing note:', note)
  noteStore.deleteNote(note.id)
}

// Watch for changes in the notes array
watch(() => noteStore.notes, () => {
  console.log('Notes updated, refreshing list')
}, { deep: true })
</script>

<style scoped>
.sidebar-note-list {
  overflow-y: auto;
  height: calc(100% - 60px); /* Adjust based on your toolbar height */
}
.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  padding-right: 8px;
}
</style>