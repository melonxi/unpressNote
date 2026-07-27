<template>
  <el-tooltip content="剪藏网页" placement="bottom">
    <el-button @click="showClipDialog" circle :loading="isClipping">
      <Archive />
    </el-button>
  </el-tooltip>
</template>

<script setup lang="ts">
import { prompt, toast } from '@/services/feedback'
import { useNoteStore } from '@/store'
import { htmlToJson } from '@/utils/editor'
import { ref } from 'vue'
import type { WebClipProgress } from '@/types/ipc'

const noteStore = useNoteStore()
const isClipping = ref(false)

const showClipDialog = async (): Promise<void> => {
  const url = await prompt({
    title: '剪藏网页',
    label: '网页地址',
    placeholder: 'https://…',
    validate: value => value.trim().length > 0 || '请输入要剪藏的网页 URL',
  })
  if (url === null) return

  isClipping.value = true
  // 剪藏是长任务，进度事件更新同一条提示，不再每步弹一条新的。
  const task = toast.task('正在剪藏网页')

  try {
    const progressHandler = (_event: unknown, status: WebClipProgress): void => {
      if (status.status === 'loading' && status.message) task.update({ message: status.message })
      else if (status.status === 'error') toast.error(status.message || '剪藏失败')
    }

    window.electronAPI.onClipProgress(progressHandler)

    const { title, content } = await window.electronAPI.clipWebContent(url.trim())
    const tiptapJson = htmlToJson(content)

    const newNoteId = await noteStore.createNote('0', title || '未命名剪藏')
    await noteStore.updateNoteInEditor(newNoteId, 'title', title || '未命名剪藏')
    await noteStore.updateNoteInEditor(newNoteId, 'content', tiptapJson)
    await noteStore.openNoteById(newNoteId)

    task.succeed('网页内容已成功剪藏')
  } catch (error) {
    console.error('剪藏失败:', error)
    task.fail('剪藏失败', { detail: error instanceof Error ? error.message : '未知错误' })
  } finally {
    // 原实现只在成功分支解绑，失败时进度监听会留在页面上。
    window.electronAPI.onClipProgress(null)
    isClipping.value = false
  }
}
</script>
