<template>
  <teleport to="body">
    <el-dialog v-model="dialogVisible" title="导入内容" width="80%" class="import-dialog">
      <el-row :gutter="20">
        <el-col :span="8">
          <el-card class="import-card">
            <template #header>
              <div class="card-header">
                <span>剪藏网页</span>
              </div>
            </template>
            <el-input v-model="url" placeholder="请输入要剪藏的网页URL"></el-input>
            <el-button 
              @click="clipWebContent" 
              type="primary" 
              style="margin-top: 10px; width: 100%;"
              :loading="isClipping"
            >
              {{ isClipping ? clipStatus : '剪藏' }}
            </el-button>
          </el-card>
        </el-col>
        <el-col :span="8">
          <el-card class="import-card">
            <template #header>
              <div class="card-header">
                <span>从图片导入</span>
              </div>
            </template>
            <el-upload
              class="upload-demo"
              drag
              action="#"
              :auto-upload="false"
              :on-change="handleImageChange"
              accept="image/*"
              :disabled="isOcrProcessing"
            >
              <el-icon class="el-icon--upload"><upload-filled /></el-icon>
              <div class="el-upload__text">
                拖拽图片到此处或 <em>点击上传</em>
              </div>
              <template #tip>
                <div class="el-upload__tip">
                  支持常见图片格式
                </div>
              </template>
            </el-upload>
            
            <div v-if="isOcrProcessing || ocrStatus" class="ocr-status">
              <el-progress 
                v-if="isOcrProcessing" 
                type="circle" 
                :percentage="100"
                status="success"
                indeterminate
              />
              <div class="status-text" :class="{ 'error': ocrStatus.includes('失败') }">
                {{ ocrStatus }}
              </div>
            </div>
          </el-card>
        </el-col>
        <el-col :span="8">
          <el-card class="import-card">
            <template #header>
              <div class="card-header">
                <span>从PDF导入</span>
              </div>
            </template>
            <p>PDF导入功能即将推出</p>
          </el-card>
        </el-col>
      </el-row>
      <el-row :gutter="20" style="margin-top: 20px;">
        <el-col :span="8">
          <el-card class="import-card">
            <template #header>
              <div class="card-header">
                <span>从JSON导入</span>
              </div>
            </template>
            <el-upload
              class="upload-demo"
              drag
              action="#"
              :auto-upload="false"
              :on-change="handleJsonChange"
              accept=".json"
            >
              <el-icon class="el-icon--upload"><upload-filled /></el-icon>
              <div class="el-upload__text">
                拖拽文件到此处或 <em>点击上传</em>
              </div>
              <template #tip>
                <div class="el-upload__tip">
                  只能上传 .json 文件
                </div>
              </template>
            </el-upload>
          </el-card>
        </el-col>
        <el-col :span="8">
          <el-card class="import-card">
            <template #header>
              <div class="card-header">
                <span>从HTML导入</span>
              </div>
            </template>
            <el-upload
              class="upload-demo"
              drag
              action="#"
              :auto-upload="false"
              :on-change="handleHtmlChange"
              accept=".html,.htm"
            >
              <el-icon class="el-icon--upload"><upload-filled /></el-icon>
              <div class="el-upload__text">
                拖拽文件到此处或 <em>点击上传</em>
              </div>
              <template #tip>
                <div class="el-upload__tip">
                  只能上传 .html 或 .htm 文件
                </div>
              </template>
            </el-upload>
          </el-card>
        </el-col>
        <el-col :span="8">
          <el-card class="import-card">
            <template #header>
              <div class="card-header">
                <span>从Markdown导入</span>
              </div>
            </template>
            <el-upload
              class="upload-demo"
              drag
              action="#"
              :auto-upload="false"
              :on-change="handleMarkdownChange"
              accept=".md"
            >
              <el-icon class="el-icon--upload"><upload-filled /></el-icon>
              <div class="el-upload__text">
                拖拽文件到此处或 <em>点击上传</em>
              </div>
              <template #tip>
                <div class="el-upload__tip">
                  只能上传 .md 文件
                </div>
              </template>
            </el-upload>
          </el-card>
        </el-col>
      </el-row>
    </el-dialog>
  </teleport>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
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
import { Table } from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import { UploadFilled } from '@element-plus/icons-vue'
import type { UploadFile } from 'element-plus'
import type { JSONContent } from '@tiptap/core'
import * as marked from 'marked'
import { createWorker } from 'tesseract.js'

const noteStore = useNoteStore()
const router = useRouter()

const dialogVisible = ref(false)
const url = ref('')
const isClipping = ref(false)
const clipStatus = ref('')
const ocrStatus = ref('')
const isOcrProcessing = ref(false)

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误'
}

async function readUploadedText(file: UploadFile): Promise<string> {
  if (!file.raw) throw new Error('未找到上传文件内容')
  return file.raw.text()
}

function isJsonContent(value: unknown): value is JSONContent {
  return typeof value === 'object'
    && value !== null
    && 'type' in value
    && typeof value.type === 'string'
}

onMounted(() => {
  window.electronAPI.onClipProgress((event, status) => {
    isClipping.value = status.status === 'loading'
    clipStatus.value = status.message || ''
    
    if (status.status === 'error') {
      ElMessage.error(status.message)
      isClipping.value = false
    }
  })
})

const clipWebContent = async () => {
  try {
    if (!url.value) {
      ElMessage.warning('请输入要剪藏的网页URL')
      return
    }
    
    isClipping.value = true
    clipStatus.value = '准备剪藏...'
    
    const { title, content } = await window.electronAPI.clipWebContent(url.value)
    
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
    dialogVisible.value = false
  } catch (error) {
    console.error('剪藏失败:', error)
    ElMessage.error('剪藏失败: ' + getErrorMessage(error))
  } finally {
    isClipping.value = false
    clipStatus.value = ''
  }
}

const handleMarkdownChange = async (file: UploadFile) => {
  try {
    const content = await readUploadedText(file)
    const html = await marked.parse(content)
    const tiptapJson = generateJSON(html, [
      Document, Paragraph, Text, Heading, BulletList, OrderedList, ListItem,
      Bold, Italic, Strike, Link, Image, CodeBlock, Blockquote,
      HorizontalRule, Table, TableRow, TableCell, TableHeader,
    ])

    const title = file.name.replace('.md', '')
    const newNoteId = await noteStore.createNote('0', title)
    await noteStore.updateNoteInEditor(newNoteId, 'title', title)
    await noteStore.updateNoteInEditor(newNoteId, 'content', tiptapJson)
    await noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
    ElMessage.success('Markdown 文件已成功导入')
    dialogVisible.value = false
  } catch (error) {
    console.error('Markdown 导入失败:', error)
    ElMessage.error('Markdown 导入失败: ' + getErrorMessage(error))
  }
}

const handleJsonChange = async (file: UploadFile) => {
  try {
    const parsed: unknown = JSON.parse(await readUploadedText(file))
    if (!isJsonContent(parsed)) throw new Error('JSON 不是有效的 TipTap 文档')

    const title = file.name.replace('.json', '')
    const newNoteId = await noteStore.createNote('0', title)
    await noteStore.updateNoteInEditor(newNoteId, 'title', title)
    await noteStore.updateNoteInEditor(newNoteId, 'content', parsed)
    await noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
    ElMessage.success('JSON 文件已成功导入')
    dialogVisible.value = false
  } catch (error) {
    console.error('JSON 导入失败:', error)
    ElMessage.error('JSON 导入失败: ' + getErrorMessage(error))
  }
}

const handleHtmlChange = async (file: UploadFile) => {
  try {
    const tiptapJson = generateJSON(await readUploadedText(file), [
      Document, Paragraph, Text, Heading, BulletList, OrderedList, ListItem,
      Bold, Italic, Strike, Link, Image, CodeBlock, Blockquote,
      HorizontalRule, Table, TableRow, TableCell, TableHeader,
    ])

    const title = file.name.replace(/\.(html|htm)$/, '')
    const newNoteId = await noteStore.createNote('0', title)
    await noteStore.updateNoteInEditor(newNoteId, 'title', title)
    await noteStore.updateNoteInEditor(newNoteId, 'content', tiptapJson)
    await noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
    ElMessage.success('HTML 文件已成功导入')
    dialogVisible.value = false
  } catch (error) {
    console.error('HTML 导入失败:', error)
    ElMessage.error('HTML 导入失败: ' + getErrorMessage(error))
  }
}

const handleImageChange = async (file: UploadFile) => {
  try {
    if (!file.raw) throw new Error('未找到上传图片内容')
    isOcrProcessing.value = true
    ocrStatus.value = '正在初始化OCR引擎...'
    
    const worker = await createWorker('chi_sim+eng')
    ocrStatus.value = '正在识别图片文字...'
    
    const { data: { text } } = await worker.recognize(file.raw)
    await worker.terminate()
    
    ocrStatus.value = '正在处理识别结果...'
    
    const html = `<p>${text.replace(/\n/g, '</p><p>')}</p>`
    const tiptapJson = generateJSON(html, [
      Document, Paragraph, Text, Heading, BulletList, OrderedList, ListItem,
      Bold, Italic, Strike, Link, Image, CodeBlock, Blockquote,
      HorizontalRule, Table, TableRow, TableCell, TableHeader,
    ])

    const newNoteId = await noteStore.createNote('0', file.name.replace(/\.(png|jpg|jpeg|gif|bmp)$/i, ''))
    await noteStore.updateNoteInEditor(newNoteId, 'title', file.name.replace(/\.(png|jpg|jpeg|gif|bmp)$/i, ''))
    await noteStore.updateNoteInEditor(newNoteId, 'content', tiptapJson)
    await noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
    
    ElMessage.success('图片识别成功')
    ocrStatus.value = ''
    dialogVisible.value = false
  } catch (error) {
    console.error('图片识别失败:', error)
    ocrStatus.value = `识别失败: ${getErrorMessage(error)}`
  } finally {
    isOcrProcessing.value = false
  }
}

defineExpose({
  showDialog: () => {
    dialogVisible.value = true
  }
})
</script>

<style scoped>
.import-dialog {
  max-width: 1000px;
}

.import-card {
  height: 100%;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.upload-demo {
  width: 100%;
}

.ocr-status {
  margin-top: 15px;
  text-align: center;
}

.status-text {
  margin-top: 10px;
  color: #409EFF;
  font-size: 14px;
}

.status-text.error {
  color: #F56C6C;
}

.el-progress {
  margin: 0 auto;
}
</style>
