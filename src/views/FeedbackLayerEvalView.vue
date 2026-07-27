<template>
  <NoteView />
</template>

<script setup lang="ts">
/**
 * 统一反馈层的确定性视觉 fixture。
 *
 * 覆盖四种语气、重复计数、长任务进度、错误详情 + 重试操作，以及 prompt 对话框
 * 与提示栈同屏（提示走 --z-overlay，必须压在 --z-modal 的对话框之上）。
 *
 * 所有提示都显式传 duration: 0，否则截图时间点不同会拍到不同数量的提示。
 */
import { nextTick, onMounted } from 'vue'
import NoteView from './NoteView.vue'
import { prompt, toast } from '@/services/feedback'
import { useLayoutStore } from '@/store/layoutStore'
import { useNoteStore, type NoteTreeItem } from '@/store/noteStore'

const notes: NoteTreeItem[] = [{
  id: 'feedback-note',
  title: '反馈层验收笔记',
  created_at: '2026-07-25T08:00:00.000Z',
  updated_at: '2026-07-25T12:00:00.000Z',
  parent_id: '0',
  is_trash: false,
  is_in_knowledge_base: true,
  is_favorite: false,
}]

const noteStore = useNoteStore()
noteStore.noteTreeMap = Object.fromEntries(notes.map(note => [note.id, note]))
noteStore.openNotes = [notes[0]]
noteStore.currentNoteId = notes[0].id

const layoutStore = useLayoutStore()
layoutStore.setMode('notes')

onMounted(() => {
  toast.success('笔记已保存', { duration: 0 })

  // 连发两次，验证去重计数（×2）而不是堆成两条。
  toast.warning('网络不稳定，已切换到本地模型', { duration: 0 })
  toast.warning('网络不稳定，已切换到本地模型', { duration: 0 })

  const task = toast.task('正在重建 RAG 向量索引')
  task.update({ message: '正在重建 RAG 向量索引（62%）', progress: 0.62 })

  toast.error('写入知识库失败', {
    detail: 'IndexedDB: QuotaExceededError\n剩余空间不足，无法写入 128 个 chunk',
    action: { label: '重试', run: () => {} },
  })

  void nextTick(() => {
    void prompt({
      title: '重命名笔记',
      message: '新名称会同时更新标签页与笔记列表。',
      label: '笔记名称',
      value: '反馈层验收笔记',
      placeholder: '请输入笔记名称',
    })
  })
})
</script>
