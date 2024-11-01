<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="$emit('update:modelValue')"
    title="高级搜索"
    width="70%"
    :close-on-click-modal="false"
    :close-on-press-escape="true"
    @closed="handleClose"
    @opened="handleOpened"
  >
    <div class="search-container">
      <!-- 搜索输入和选项 -->
      <div class="search-header">
        <el-input
          ref="searchInput"
          v-model="searchQuery"
          placeholder="输入搜索关键词"
          clearable
          @keyup.enter="handleSearch"
        >
          <template #prefix>
            <el-tooltip content="使用 Ctrl+F 快速打开搜索" placement="bottom">
              <search theme="outline" style="margin-right: 8px"/>
            </el-tooltip>
          </template>
          <template #append>
            <el-button @click="handleSearch" :loading="isSearching">
              <search theme="outline"/>
            </el-button>
          </template>
        </el-input>

        <!-- 搜索选项 -->
        <div class="search-options">
          <el-checkbox v-model="useSemanticSearch">使用语义搜索</el-checkbox>
          <el-checkbox v-model="includeChats">包含相关聊天</el-checkbox>
          <el-select 
            v-model="selectedTags" 
            multiple 
            collapse-tags 
            placeholder="选择标签过滤"
            class="tag-select"
          >
            <el-option
              v-for="tag in tags"
              :key="tag.id"
              :label="tag.name"
              :value="tag.id"
            />
          </el-select>
        </div>
      </div>

      <!-- 搜索结果 -->
      <div class="search-results" v-if="searchResults.length > 0">
        <el-tabs v-model="activeTab">
          <!-- 笔记结果 -->
          <el-tab-pane label="笔记" name="notes">
            <el-scrollbar height="400px">
              <div
                v-for="result in noteResults"
                :key="result.id"
                class="search-result-item"
                @click="openNote(result)"
              >
                <div class="result-header">
                  <div class="result-title">{{ result.title }}</div>
                  <div class="result-score" v-if="result.score">
                    相关度: {{ (result.score * 100).toFixed(1) }}%
                  </div>
                </div>
                <div class="result-path">{{ getNotePath(result.id) }}</div>
                <div class="result-preview" v-html="result.preview"></div>
                <div class="result-tags" v-if="result.tags && result.tags.length">
                  <el-tag
                    v-for="tag in result.tags"
                    :key="tag.id"
                    size="small"
                    class="tag-item"
                  >
                    {{ tag.name }}
                  </el-tag>
                </div>
              </div>
            </el-scrollbar>
          </el-tab-pane>

          <!-- 聊天结果 -->
          <el-tab-pane label="相关聊天" name="chats" v-if="includeChats">
            <el-scrollbar height="400px">
              <div
                v-for="result in chatResults"
                :key="result.id"
                class="search-result-item"
                @click="openChat(result)"
              >
                <div class="result-header">
                  <div class="result-title">{{ result.title }}</div>
                  <div class="result-score" v-if="result.score">
                    相关度: {{ (result.score * 100).toFixed(1) }}%
                  </div>
                </div>
                <div class="result-preview">{{ result.preview }}</div>
              </div>
            </el-scrollbar>
          </el-tab-pane>
        </el-tabs>
      </div>
      <div v-else-if="hasSearched" class="no-results">
        未找到匹配的结果
      </div>
    </div>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import { Search } from '@icon-park/vue-next'
import { useNoteStore } from '@/store'
import { useTagStore } from '@/store'
import { useDocChatStore } from '@/store'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'

const props = defineProps({
  modelValue: {
    type: Boolean,
    required: true
  }
})

const emit = defineEmits(['update:modelValue'])
const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const router = useRouter()

// 搜索状态
const searchQuery = ref('')
const searchResults = ref([])
const hasSearched = ref(false)
const isSearching = ref(false)
const activeTab = ref('notes')

// 搜索选项
const useSemanticSearch = ref(false)
const includeChats = ref(true)
const selectedTags = ref([])

// 计算属性
const tags = computed(() => tagStore.tags)
const noteResults = computed(() => 
  searchResults.value.filter(result => result.type === 'note')
)
const chatResults = computed(() => 
  searchResults.value.filter(result => result.type === 'chat')
)

// 生成预览文本
const generatePreview = (noteContent, query) => {
  if (!noteContent) return ''
  
  let content = ''
  
  // 处理不同类型的笔记内容
  if (typeof noteContent === 'string') {
    content = noteContent
  } else if (noteContent.content) {
    content = typeof noteContent.content === 'string' 
      ? noteContent.content 
      : JSON.stringify(noteContent.content)
  } else {
    content = JSON.stringify(noteContent)
  }

  // 转换为小写以进行不区分大小写的搜索
  const lowerContent = content.toLowerCase()
  const lowerQuery = query.toLowerCase()
  
  // 查找查询词在内容中的位置
  const index = lowerContent.indexOf(lowerQuery)
  
  if (index === -1) {
    // 如果没有找到匹配，返回内容的前100个字符
    return content.slice(0, 100) + '...'
  }
  
  // 计算预览窗口的起始和结束位置
  const previewLength = 100 // 预览文本的总长度
  const contextLength = Math.floor((previewLength - query.length) / 2) // 查询词前后的上下文长度
  
  let start = Math.max(0, index - contextLength)
  let end = Math.min(content.length, index + query.length + contextLength)
  
  // 添加省略号
  let preview = ''
  if (start > 0) {
    preview += '...'
  }
  
  // 提取预览文本
  preview += content.slice(start, end)
  
  if (end < content.length) {
    preview += '...'
  }
  
  // 高亮匹配的文本
  const highlightedPreview = preview.replace(
    new RegExp(query, 'gi'),
    match => `<span class="highlight">${match}</span>`
  )
  
  return highlightedPreview
}

// 获取笔记路径
const getNotePath = (noteId) => {
  const note = noteStore.noteTreeMap[noteId]
  if (!note) return ''

  const path = []
  let currentNote = note
  
  while (currentNote && currentNote.parent_id !== '0') {
    const parentNote = noteStore.noteTreeMap[currentNote.parent_id]
    if (!parentNote) break
    path.unshift(parentNote.title)
    currentNote = parentNote
  }
  
  return path.join(' / ')
}

// 处理搜索
const handleSearch = async () => {
  if (!searchQuery.value.trim()) {
    ElMessage.warning('请输入搜索关键词')
    return
  }

  try {
    isSearching.value = true
    const results = await performSearch(searchQuery.value)
    searchResults.value = results
    hasSearched.value = true
  } catch (error) {
    console.error('搜索失败:', error)
    ElMessage.error('搜索失败')
  } finally {
    isSearching.value = false
  }
}

// 执行搜索
const performSearch = async (query) => {
  const results = []

  // 1. 关键词搜索笔记
  const keywordResults = await searchNotesByKeyword(query)
  results.push(...keywordResults)

  // 2. 语义搜索（如果启用）
  if (useSemanticSearch.value) {
    const semanticResults = await searchNotesBySemantic(query)
    mergeResults(results, semanticResults)
  }

  // 3. 标签过滤
  if (selectedTags.value.length > 0) {
    await filterResultsByTags(results)
  }

  // 4. 搜索相关聊天（如果启用）
  if (includeChats.value) {
    const chatResults = await searchRelatedChats(query)
    results.push(...chatResults)
  }

  // 5. 排序结果
  return sortResults(results)
}

// 关键词搜索
const searchNotesByKeyword = async (query) => {
  const allNotes = Object.values(noteStore.noteTreeMap)
  return allNotes
    .filter(note => !note.is_trash)
    .filter(note => {
      const noteContent = noteStore.noteContents[note.id]
      const content = noteContent ? JSON.stringify(noteContent) : ''
      return note.title.toLowerCase().includes(query.toLowerCase()) ||
             content.toLowerCase().includes(query.toLowerCase())
    })
    .map(note => ({
      id: note.id,
      type: 'note',
      title: note.title,
      preview: generatePreview(noteStore.noteContents[note.id], query),
      score: calculateKeywordScore(note, query),
      tags: [] // 将在后续步骤中填充
    }))
}

// 语义搜索
const searchNotesBySemantic = async (query) => {
  try {
    const semanticResults = await window.electronAPI.searchSimilarNotes(query, 10)
    return semanticResults.map(([note, score]) => ({
      id: note.metadata.noteId,
      type: 'note',
      title: noteStore.noteTreeMap[note.metadata.noteId]?.title,
      preview: generatePreview({ content: note.pageContent }, query),
      score: 1 - score, // 将距离转换为相似度分数
      tags: []
    }))
  } catch (error) {
    console.error('语义搜索失败:', error)
    return []
  }
}

// 合并搜索结果
const mergeResults = (existingResults, newResults) => {
  for (const newResult of newResults) {
    const existingIndex = existingResults.findIndex(r => r.id === newResult.id)
    if (existingIndex === -1) {
      existingResults.push(newResult)
    } else {
      // 使用较高的分数
      existingResults[existingIndex].score = Math.max(
        existingResults[existingIndex].score,
        newResult.score
      )
    }
  }
}

// 标签过滤
const filterResultsByTags = async (results) => {
  for (const result of results) {
    if (result.type === 'note') {
      const noteTags = await tagStore.getTagsForNote(result.id)
      result.tags = noteTags
      if (!noteTags.some(tag => selectedTags.value.includes(tag.id))) {
        result.score = 0 // 将不匹配标签的结果评分设为0
      }
    }
  }
}

// 搜索相关聊天
const searchRelatedChats = async (query) => {
  const allChats = docChatStore.docChats
  const results = []

  // 关键词搜索聊天记录
  for (const chat of allChats) {
    const matchScore = calculateChatMatchScore(chat, query)
    if (matchScore > 0) {
      results.push({
        id: chat.id,
        type: 'chat',
        title: chat.title,
        preview: generateChatPreview(chat, query),
        score: matchScore
      })
    }
  }

  // 语义搜索（如果启用）
  if (useSemanticSearch.value) {
    try {
      const semanticResults = await window.electronAPI.searchSimilarChats(query, 5)
      for (const [chat, score] of semanticResults) {
        results.push({
          id: chat.metadata.chatId,
          type: 'chat',
          title: docChatStore.docChats.find(c => c.id === chat.metadata.chatId)?.title,
          preview: chat.pageContent,
          score: 1 - score
        })
      }
    } catch (error) {
      console.error('聊天语义搜索失败:', error)
    }
  }

  return results
}

// 计算关键词匹配分数
const calculateKeywordScore = (note, query) => {
  const titleMatch = note.title.toLowerCase().includes(query.toLowerCase())
  const content = noteStore.noteContents[note.id]
  const contentStr = content ? JSON.stringify(content) : ''
  const contentMatch = contentStr.toLowerCase().includes(query.toLowerCase())
  
  return titleMatch ? 0.8 : (contentMatch ? 0.5 : 0)
}

// 计算聊天匹配分数
const calculateChatMatchScore = (chat, query) => {
  const titleMatch = chat.title.toLowerCase().includes(query.toLowerCase())
  const contentMatch = chat.messages.some(msg => 
    msg.content.toLowerCase().includes(query.toLowerCase())
  )
  
  return titleMatch ? 0.7 : (contentMatch ? 0.4 : 0)
}

// 生成聊天预览
const generateChatPreview = (chat, query) => {
  const relevantMessage = chat.messages.find(msg => 
    msg.content.toLowerCase().includes(query.toLowerCase())
  )
  if (!relevantMessage) return chat.summary || ''
  
  const index = relevantMessage.content.toLowerCase().indexOf(query.toLowerCase())
  const start = Math.max(0, index - 50)
  const end = Math.min(relevantMessage.content.length, index + 50)
  let preview = relevantMessage.content.slice(start, end)
  
  if (start > 0) preview = '...' + preview
  if (end < relevantMessage.content.length) preview = preview + '...'
  
  return preview
}

// 排序结果
const sortResults = (results) => {
  return results
    .filter(result => result.score > 0)
    .sort((a, b) => b.score - a.score)
}

// 打开笔记
const openNote = async (result) => {
  await noteStore.openNoteById(result.id)
  router.push(`/note/${result.id}`)
  emit('update:modelValue', false)
}

// 打开聊天
const openChat = (result) => {
  docChatStore.setCurrentDocChat(result.id)
  emit('update:modelValue', false)
}

// 关闭对话框
const handleClose = () => {
  searchQuery.value = ''
  searchResults.value = []
  hasSearched.value = false
  useSemanticSearch.value = false
  selectedTags.value = []
  emit('update:modelValue', false)
}

const searchInput = ref(null)

// 添加对话框打开后的处理函数
const handleOpened = () => {
  nextTick(() => {
    searchInput.value?.focus()
  })
}

// 监听对话框显示状态
watch(() => props.modelValue, (newValue) => {
  if (newValue) {
    // ���用 nextTick 确保 DOM 已更新
    nextTick(() => {
      searchInput.value?.focus()
    })
  }
})
</script>

<style scoped>
.search-container {
  padding: 0 20px;
}

.search-results {
  margin-top: 20px;
}

.search-result-item {
  padding: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
  transition: background-color 0.3s;
}

.search-result-item:hover {
  background-color: var(--el-fill-color-lighter);
}

.result-title {
  font-size: 16px;
  font-weight: bold;
  color: var(--el-text-color-primary);
}

.result-path {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin: 4px 0;
}

.result-preview {
  font-size: 14px;
  color: var(--el-text-color-regular);
  margin-top: 8px;
}

.no-results {
  text-align: center;
  padding: 40px;
  color: var(--el-text-color-secondary);
}

:deep(mark) {
  background-color: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
  padding: 0 2px;
  border-radius: 2px;
}

.search-header {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.search-options {
  display: flex;
  align-items: center;
  gap: 16px;
}

.tag-select {
  width: 240px;
}

.result-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.result-score {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.result-tags {
  margin-top: 8px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.tag-item {
  margin-right: 4px;
}

/* 添加高亮样式 */
:deep(.highlight) {
  background-color: var(--el-color-warning-light-9);
  padding: 0 2px;
  border-radius: 2px;
  font-weight: bold;
}

/* 预览文本样式 */
.result-preview {
  margin: 8px 0;
  color: var(--el-text-color-regular);
  font-size: 14px;
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.result-path {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}
</style>
