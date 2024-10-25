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
import { generateJSON } from '@tiptap/html'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import Heading from '@tiptap/extension-heading'
import BulletList from '@tiptap/extension-bullet-list'
import OrderedList from '@tiptap/extension-ordered-list'
import ListItem from '@tiptap/extension-list-item'
import Bold from '@tiptap/extension-bold'
import Italic from '@tiptap/extension-italic'
import Strike from '@tiptap/extension-strike'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import CodeBlock from '@tiptap/extension-code-block'
import Blockquote from '@tiptap/extension-blockquote'
import HorizontalRule from '@tiptap/extension-horizontal-rule'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'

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
      
      const tiptapJson = generateJSON(content, [
        Document, Paragraph, Text, Heading, BulletList, OrderedList, ListItem,
        Bold, Italic, Strike, Link, Image, CodeBlock, Blockquote,
        HorizontalRule, Table, TableRow, TableCell, TableHeader,
      ])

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
