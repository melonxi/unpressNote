<template>
  <div class="storage-settings">
    <h2>存储设置</h2>
    
    <div class="settings-section">
      <h3>向量索引管理</h3>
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
  padding: 20px;
}

.settings-section {
  margin-bottom: 30px;
}

h2 {
  margin-bottom: 20px;
  font-size: 1.5em;
}

h3 {
  margin-bottom: 16px;
  font-size: 1.2em;
}

.button-group {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
</style>
