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
      :filter-node-method="filterNode"
      ref="tree"
    >
      <template #default="{ node, data }">
        <span class="custom-tree-node">
          <span>{{ node.label }}</span>
          <span>
            <el-button
              type="text"
              size="small"
              @click.stop="() => addChildNote(data)"
            >
              Add
            </el-button>
            <el-button
              type="text"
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
const tree = ref(null)

const filteredNotes = computed(() => {
  return noteStore.buildNoteTree(noteStore.notes)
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

const addChildNote = async (parentNote) => {
  const newNote = {
    title: 'New Child Note',
    content: '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  const addedNote = await noteStore.addNote(newNote, parentNote.id)
  noteStore.openNote(addedNote)
  router.push(`/note/${addedNote.id}`)
}

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

watch(searchQuery, (val) => {
  tree.value.filter(val)
})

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
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  padding-right: 8px;
}

.custom-tree-node .el-button {
  margin-left: 10px;
}
</style>
