<template>
  <div class="sidebar-favorites">
    <el-input
      v-model="filterText"
      placeholder="搜索收藏"
      size="small"
    >
      <template #prefix>
        <el-icon><Search /></el-icon>
      </template>
    </el-input>
    <div class="tree-container">
      <el-tree
        v-if="favoriteNotes.length > 0"
        ref="treeRef"
        :data="favoriteNotes"
        :props="defaultProps"
        :filter-node-method="filterNode"
        @node-click="handleNodeClick"
      >
        <template #default="{ node, data }">
          <span class="custom-tree-node">
            <span class="node-content">
              <el-icon class="custom-tree-icon"><Document /></el-icon>
              <span class="note-title">{{ node.label }}</span>
            </span>
            <span class="node-actions">
              <el-icon class="action-icon" @click.stop="unfavoriteNote(data.id)"><Star /></el-icon>
            </span>
          </span>
        </template>
      </el-tree>
      <div v-else class="empty-state">No Favorite</div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { Star, Document, Search } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const router = useRouter()
const treeRef = ref(null)
const filterText = ref('')

const favoriteNotes = computed(() => noteStore.favoriteNotes)

const defaultProps = {
  children: 'children',
  label: 'title',
}

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data) => {
  noteStore.openNote(data)
  noteStore.setCurrentNote(data.id)
  router.push(`/note/${data.id}`)
}

const unfavoriteNote = (noteId) => {
  noteStore.toggleFavorite(noteId)
}
</script>

<style scoped>
.sidebar-favorites {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  display: flex; // 添加这一行
  flex-direction: column; // 添加这一行
}

:deep(.el-tree) {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
  border-radius: 4px;
  padding: 0 8px;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-xsmall);
}

.node-content {
  display: flex;
  align-items: center;
  flex: 1;
}

.note-title {
  margin-left: 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden;
}

.action-icon {
  font-size: 16px;
  cursor: pointer;
  margin-left: 8px;
}

:deep(.el-tree-node__content:hover) .node-actions {
  visibility: visible;
}

:deep(.el-empty) {
  margin-top: 20px;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1; // 添加这一行
  color: var(--el-text-color-secondary);
  font-size: 14px;
}
</style>
