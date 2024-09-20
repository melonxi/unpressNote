<template>
  <div class="sidebar-note-list">
    <div class="search-container">
      <el-input
        v-model="searchQuery"
        placeholder="Search notes"
        prefix-icon="el-icon-search"
      />
    </div>
    <el-scrollbar class="tree-container">
      <el-tree
        :data="filteredNotes"
        :props="defaultProps"
        @node-click="handleNodeClick"
        :filter-node-method="filterNode"
        ref="tree"
      >
        <template #default="{ node, data }">
          <div class="custom-tree-node">
            <span class="node-label">{{ node.label }}</span>
            <span class="node-actions">
              <el-button
                type="text"
                size="small"
                @click.stop="() => addChildNote(data)"
                icon="el-icon-plus"
              />
              <el-button
                type="text"
                size="small"
                @click.stop="() => removeNote(data)"
                icon="el-icon-delete"
              />
            </span>
          </div>
        </template>
      </el-tree>
    </el-scrollbar>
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

const maxTitleLength = 20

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

const showButtons = (node) => {
  node.showButtons = true
}

const hideButtons = (node) => {
  node.showButtons = false
}

const truncateTitle = (title) => {
  if (title.length <= maxTitleLength) return title
  return title.slice(0, maxTitleLength) + '...'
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
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search-container {
  padding: var(--padding);
  flex-shrink: 0;
}

.tree-container {
  flex: 1;
  overflow: hidden;
}

:deep(.el-scrollbar__wrap) {
  overflow-x: hidden;
}

:deep(.el-scrollbar__view) {
  height: 100%;
}

:deep(.el-tree) {
  background-color: transparent;
  height: 100%;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 8px;
}

.node-label {
  font-size: var(--font-size-medium);
  flex-grow: 1;
  margin-right: 8px;
}

.node-actions {
  display: flex;
  align-items: center;
  opacity: 0;
  transition: opacity 0.3s ease;
}

.custom-tree-node:hover .node-actions {
  opacity: 1;
}

:deep(.el-tree-node__content) {
  height: 40px;
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--background-color);
}

:deep(.el-tree-node:focus > .el-tree-node__content) {
  background-color: var(--primary-light);
  color: var(--surface-color);
}

:deep(.el-button--text) {
  padding: 2px;
  color: var(--text-secondary);
  background-color: var(--surface-color);
  border: 1px solid transparent;
}

:deep(.el-button--text:hover) {
  color: var(--primary-color);
  border-color: var(--primary-color);
}
</style>
