<template>
  <div class="storage-settings">
    <div class="settings-section">
      <h3>向量索引管理</h3>
      <p class="section-description">
        删除向量索引将清除相关搜索数据，但不会影响原始内容。
      </p>
      <div class="button-group">
        <el-button @click="handleDeleteIndex('rag')" type="danger" plain>
          删除RAG向量索引
        </el-button>
        <el-button @click="handleDeleteIndex('note')" type="danger" plain>
          删除笔记向量索引
        </el-button>
        <el-button @click="handleDeleteIndex('chat')" type="danger" plain>
          删除对话向量索引
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ElMessage } from 'element-plus'

const handleDeleteIndex = async (type) => {
  try {
    switch (type) {
      case 'rag':
        await window.electronAPI.deleteSavedRagIndex()
        ElMessage.success('RAG向量索引已删除')
        break
      case 'note':
        await window.electronAPI.deleteSavedNoteIndex()
        ElMessage.success('笔记向量索引已删除')
        break
      case 'chat':
        await window.electronAPI.deleteSavedChatIndex()
        ElMessage.success('对话向量索引已删除')
        break
    }
  } catch (error) {
    ElMessage.error(`操作失败: ${error.message}`)
  }
}
</script>

<style scoped>
.storage-settings {
  padding-left: 12px;
  padding-right: 12px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
  color: #37352f;
}

.settings-section {
  padding: 12px 0;
  margin-bottom: 20px;
}

h3 {
  margin-bottom: 16px;
  font-size: 1.2em;
  color: rgb(55, 53, 47);
  font-weight: 500;
}

.section-description {
  color: rgb(55, 53, 47, 0.65);
  margin-bottom: 20px;
  font-size: 14px;
  line-height: 1.5;
}

.button-group {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

:deep(.el-button) {
  border-radius: 6px;
}

:deep(.el-button--danger.is-plain) {
  background-color: rgba(245, 108, 108, 0.05);
}

:deep(.el-button--danger.is-plain:hover) {
  background-color: var(--el-button-danger-bg-color);
}
</style>
