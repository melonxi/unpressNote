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
  noteStore.openNote(data)
  router.push(`/note/${data.id}`)
}

const removeNote = (note) => {
  noteStore.deleteNote(note.id)
}

watch(() => noteStore.notes, () => {
  console.log('Notes updated, refreshing list')
}, { deep: true })
</script>

<style scoped>
.sidebar-note-list {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sidebar-note-list .el-input {
  margin-bottom: 10px;
  flex-shrink: 0;
}

.sidebar-note-list .el-tree {
  flex-grow: 1;
  overflow: auto;
}

.custom-tree-node {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.custom-tree-node .el-button {
  margin-left: 10px;
}
</style>
