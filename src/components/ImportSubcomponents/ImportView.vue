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
              <el-icon class="el-icon--upload"><Upload /></el-icon>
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
                <span>从 PDF / TXT 导入</span>
              </div>
            </template>
            <el-upload
              class="upload-demo"
              drag
              action="#"
              :auto-upload="false"
              :on-change="handleDocumentChange"
              accept=".pdf,.txt,text/plain,application/pdf"
              :disabled="isDocumentProcessing"
            >
              <el-icon class="el-icon--upload"><Upload /></el-icon>
              <div class="el-upload__text">拖拽 PDF 或 TXT 到此处，或 <em>点击上传</em></div>
              <template #tip><div class="el-upload__tip">导入后自动加入知识库并建立索引</div></template>
            </el-upload>
            <div v-if="isDocumentProcessing" class="status-text">正在提取文档内容并建立索引…</div>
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
              <el-icon class="el-icon--upload"><Upload /></el-icon>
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
              <el-icon class="el-icon--upload"><Upload /></el-icon>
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
              <el-icon class="el-icon--upload"><Upload /></el-icon>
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
import { Upload } from 'lucide-vue-next'
import { ref, onMounted } from 'vue'
import { toast } from '@/services/feedback'
import { useNoteStore } from '@/store'
import type { NoteSource } from '@/store/noteStore'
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
import type { UploadFile } from 'element-plus'
import type { JSONContent } from '@tiptap/core'
import * as marked from 'marked'
import { createWorker } from 'tesseract.js'
import * as pdfjsLib from 'pdfjs-dist'

const noteStore = useNoteStore()
const router = useRouter()

const dialogVisible = ref(false)
const url = ref('')
const isClipping = ref(false)
const clipStatus = ref('')
const ocrStatus = ref('')
const isOcrProcessing = ref(false)
const isDocumentProcessing = ref(false)

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('/pdf-worker/pdf.worker.min.mjs', import.meta.url).href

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

function filenameWithoutExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '') || '未命名导入'
}

function plainTextToTiptap(text: string): JSONContent {
  const content: JSONContent[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  for (const line of lines) {
    content.push(line.trim()
      ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
      : { type: 'paragraph' })
  }
  if (!content.length) content.push({ type: 'paragraph' })
  return { type: 'doc', content }
}

async function saveImportedNote(title: string, content: JSONContent, source: NoteSource): Promise<string> {
  const newNoteId = await noteStore.createNote('0', title, {
    content,
    isInKnowledgeBase: true,
    source,
  })
  await noteStore.openNoteById(newNoteId)
  router.push(`/note/${newNoteId}`)
  return newNoteId
}

onMounted(() => {
  window.electronAPI.onClipProgress((event, status) => {
    isClipping.value = status.status === 'loading'
    clipStatus.value = status.message || ''
    
    if (status.status === 'error') {
      toast.error(status.message || '剪藏失败')
      isClipping.value = false
    }
  })
})

const clipWebContent = async () => {
  try {
    if (!url.value) {
      toast.warning('请输入要剪藏的网页URL')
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

    await saveImportedNote(title || '未命名剪藏', tiptapJson, { kind: 'web_clip', url: url.value, importedAt: new Date().toISOString() })
    
    toast.success('网页内容已成功剪藏')
    dialogVisible.value = false
  } catch (error) {
    console.error('剪藏失败:', error)
    toast.error('剪藏失败: ' + getErrorMessage(error))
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

    const title = filenameWithoutExtension(file.name)
    await saveImportedNote(title, tiptapJson, { kind: 'markdown', filename: file.name, importedAt: new Date().toISOString() })
    toast.success('Markdown 文件已成功导入')
    dialogVisible.value = false
  } catch (error) {
    console.error('Markdown 导入失败:', error)
    toast.error('Markdown 导入失败: ' + getErrorMessage(error))
  }
}

const handleJsonChange = async (file: UploadFile) => {
  try {
    const parsed: unknown = JSON.parse(await readUploadedText(file))
    if (!isJsonContent(parsed)) throw new Error('JSON 不是有效的 TipTap 文档')

    const title = filenameWithoutExtension(file.name)
    await saveImportedNote(title, parsed, { kind: 'json', filename: file.name, importedAt: new Date().toISOString() })
    toast.success('JSON 文件已成功导入')
    dialogVisible.value = false
  } catch (error) {
    console.error('JSON 导入失败:', error)
    toast.error('JSON 导入失败: ' + getErrorMessage(error))
  }
}

const handleHtmlChange = async (file: UploadFile) => {
  try {
    const tiptapJson = generateJSON(await readUploadedText(file), [
      Document, Paragraph, Text, Heading, BulletList, OrderedList, ListItem,
      Bold, Italic, Strike, Link, Image, CodeBlock, Blockquote,
      HorizontalRule, Table, TableRow, TableCell, TableHeader,
    ])

    const title = filenameWithoutExtension(file.name)
    await saveImportedNote(title, tiptapJson, { kind: 'html', filename: file.name, importedAt: new Date().toISOString() })
    toast.success('HTML 文件已成功导入')
    dialogVisible.value = false
  } catch (error) {
    console.error('HTML 导入失败:', error)
    toast.error('HTML 导入失败: ' + getErrorMessage(error))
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

    await saveImportedNote(filenameWithoutExtension(file.name), tiptapJson, { kind: 'image_ocr', filename: file.name, importedAt: new Date().toISOString() })
    
    toast.success('图片识别成功')
    ocrStatus.value = ''
    dialogVisible.value = false
  } catch (error) {
    console.error('图片识别失败:', error)
    ocrStatus.value = `识别失败: ${getErrorMessage(error)}`
  } finally {
    isOcrProcessing.value = false
  }
}

const handleDocumentChange = async (file: UploadFile) => {
  try {
    if (!file.raw) throw new Error('未找到上传文件内容')
    isDocumentProcessing.value = true
    const extension = file.name.split('.').pop()?.toLowerCase()
    const title = filenameWithoutExtension(file.name)
    if (extension === 'txt') {
      await saveImportedNote(title, plainTextToTiptap(await file.raw.text()), {
        kind: 'text', filename: file.name, importedAt: new Date().toISOString(),
      })
      toast.success('TXT 文件已导入并加入知识库')
    } else if (extension === 'pdf') {
      const pdf = await pdfjsLib.getDocument({ data: await file.raw.arrayBuffer() }).promise
      const pages: string[] = []
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber)
        const text = await page.getTextContent()
        pages.push(text.items.map((item) => 'str' in item ? item.str : '').join(' '))
      }
      const content: JSONContent = {
        type: 'doc',
        content: pages.flatMap((page, index) => [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: `第 ${index + 1} 页` }] },
          ...((plainTextToTiptap(page).content || []) as JSONContent[]),
        ]),
      }
      await saveImportedNote(title, content, { kind: 'pdf', filename: file.name, importedAt: new Date().toISOString() })
      toast.success('PDF 文件已导入并加入知识库')
    } else {
      throw new Error('仅支持 PDF 或 TXT 文件')
    }
    dialogVisible.value = false
  } catch (error) {
    console.error('文档导入失败:', error)
    toast.error('文档导入失败: ' + getErrorMessage(error))
  } finally {
    isDocumentProcessing.value = false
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
  color: var(--accent);
  font-size: var(--app-text-sm);
}

.status-text.error {
  color: var(--destructive);
}

.el-progress {
  margin: 0 auto;
}
</style>
