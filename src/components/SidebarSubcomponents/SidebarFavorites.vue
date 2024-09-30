<template>
  <div class="sidebar-favorites">
    <el-empty v-if="favoriteNotes.length === 0" description="暂无收藏笔记" />
    <el-tree
      v-else
      :data="favoriteNotes"
      :props="defaultProps"
      @node-click="handleNodeClick"
    >
      <template #default="{ node, data }">
        <span class="custom-tree-node">
          <span class="node-content">
            <el-icon><Document /></el-icon>
            <span>{{ node.label }}</span>
          </span>
          <span class="node-actions">
            <el-dropdown @command="(command) => handleCommand(command, data)">
              <el-icon class="action-icon"><MoreFilled /></el-icon>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="unfavorite">
                    <el-icon><Star /></el-icon>
                    取消收藏
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </span>
        </span>
      </template>
    </el-tree>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { StarFilled, Star, Document, MoreFilled } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const router = useRouter()

const favoriteNotes = computed(() => noteStore.favoriteNotes)

const defaultProps = {
  children: 'children',
  label: 'title',
}

const handleNodeClick = (data) => {
  noteStore.openNote(data)
  noteStore.setCurrentNote(data.id)
  router.push(`/note/${data.id}`)
}

const handleCommand = (command, data) => {
  if (command === 'unfavorite') {
    noteStore.toggleFavorite(data.id)
  }
}
</script>

<style scoped>
.sidebar-favorites {
  height: 100%;
  overflow-y: auto;
  padding: 16px;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  padding-right: 8px;
}

.node-content {
  display: flex;
  align-items: center;
  cursor: pointer;
  flex: 1;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden;
}

.action-icon {
  font-size: 16px;
  color: var(--gray-5);
  cursor: pointer;
  margin-left: 8px;
}

.action-icon:hover {
  color: var(--primary-color);
}

:deep(.el-tree-node__content:hover) .node-actions {
  visibility: visible;
}

:deep(.el-tree) {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
  border-radius: 4px;
  transition: all 0.3s;
  display: flex;
  align-items: center;
  padding: 0 8px;
  background-color: transparent;
  color: var(--gray-5);
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--gray-3);
}

:deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

:deep(.el-tree-node__expand-icon) {
  display: none;
}

.el-dropdown-item .el-icon {
  margin-right: 5px;
}

:deep(.el-empty) {
  padding: 20px 0;
}
</style>
