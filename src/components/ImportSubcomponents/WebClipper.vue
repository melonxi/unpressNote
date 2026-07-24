<template>
  <el-tooltip content="剪藏网页" placement="bottom">
    <el-button @click="showClipDialog" circle :loading="isClipping">
      <Warehousing theme="outline" />
    </el-button>
  </el-tooltip>
</template>

<script setup lang="ts">
import { Warehousing } from '@icon-park/vue-next'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useNoteStore } from '@/store'
import { htmlToJson } from '@/utils/editor'
import { ref } from 'vue'
import type { WebClipProgress } from '@/types/ipc'

const noteStore = useNoteStore()
const isClipping = ref(false)

const showClipDialog = async (): Promise<void> => {
  try {
    const { value: url } = await ElMessageBox.prompt('请输入要剪藏的网页URL', '剪藏网页', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
    })
    if (url) {
      isClipping.value = true
      
      const progressHandler = (_event: unknown, status: WebClipProgress): void => {
        if (status.status === 'loading') {
          ElMessage({
            type: 'info',
            message: status.message,
            duration: 1000
          })
        } else if (status.status === 'error') {
          ElMessage.error(status.message)
        }
      }
      
      window.electronAPI.onClipProgress(progressHandler)
      
      const { title, content } = await window.electronAPI.clipWebContent(url)
      const tiptapJson = htmlToJson(content)
      
      const newNoteId = await noteStore.createNote('0', title || '未命名剪藏')
      await noteStore.updateNoteInEditor(newNoteId, 'title', title || '未命名剪藏')
      await noteStore.updateNoteInEditor(newNoteId, 'content', tiptapJson)
      await noteStore.openNoteById(newNoteId)
      
      ElMessage.success('网页内容已成功剪藏')
      
      window.electronAPI.onClipProgress(null)
    }
  } catch (error) {
    console.error('剪藏失败:', error)
    const message = error instanceof Error ? error.message : '未知错误'
    ElMessage.error(`剪藏失败: ${message}`)
  } finally {
    isClipping.value = false
  }
}
</script>
