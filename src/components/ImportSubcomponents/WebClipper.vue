<template>
  <el-tooltip content="剪藏网页" placement="bottom">
    <el-button @click="showClipDialog" circle>
      <Warehousing theme="outline" />
    </el-button>
  </el-tooltip>
</template>

<script setup>
import { Warehousing } from '@icon-park/vue-next'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { htmlToJson } from '@/utils/editor'

const noteStore = useNoteStore()
const router = useRouter()

const showClipDialog = async () => {
  try {
    const { value: url } = await ElMessageBox.prompt('请输入要剪藏的网页URL', '剪藏网页', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
    })
    if (url) {
      const { title, content } = await window.electronAPI.clipWebContent(url)
      const tiptapJson = htmlToJson(content)
      
      const newNoteId = await noteStore.createNote('0', title || '未命名剪藏')
      await noteStore.updateNoteInEditor(newNoteId, 'title', title || '未命名剪藏')
      await noteStore.updateNoteInEditor(newNoteId, 'content', tiptapJson)
      await noteStore.openNoteById(newNoteId)
      router.push(`/note/${newNoteId}`)
      
      ElMessage.success('网页内容已成功剪藏')
    }
  } catch (error) {
    console.error('剪藏失败:', error)
    ElMessage.error('剪藏失败: ' + (error.message || '未知错误'))
  }
}
</script>
