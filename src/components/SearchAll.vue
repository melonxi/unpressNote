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

      <!-- 索引状态提示 -->
      <div class="search-status" v-if="isIndexing">
        <el-alert
          title="正在索引笔记内容..."
          type="info"
          :closable="false"
          show-icon
        />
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
                  <div class="result-meta">
                    <span class="result-match-type">{{ result.matchType }}</span>
                    <span class="result-score">
                      相关度: {{ (result.score * 100).toFixed(1) }}%
                    </span>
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
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import { Search } from '@icon-park/vue-next'
import { useNoteStore, useTagStore, useDocChatStore, useSearchStore } from '@/store'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'

// Props and emits
const props = defineProps({
  modelValue: {
    type: Boolean,
    required: true,
    default: false
  }
})

const emit = defineEmits(['update:modelValue'])

// Store instances
const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const searchStore = useSearchStore()
const router = useRouter()

// Refs
const searchInput = ref(null)
const searchQuery = ref('')
const searchResults = ref([])
const hasSearched = ref(false)
const isSearching = ref(false)
const activeTab = ref('notes')
const useSemanticSearch = ref(false)
const includeChats = ref(true)
const selectedTags = ref([])

// Computed
const tags = computed(() => tagStore.tags)
const noteResults = computed(() => 
  searchResults.value.filter(result => result.type === 'note')
)
const chatResults = computed(() => 
  searchResults.value.filter(result => result.type === 'chat')
)
const isIndexing = computed(() => searchStore.isIndexing)

// Methods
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

const performSearch = async (query) => {
  const results = []

  // 1. 基础搜索
  const searchResults = await searchStore.search(query, { limit: 20 })
  // 等待所有 Promise 解析完成
  const resolvedResults = await Promise.all(searchResults)
  const noteResults = resolvedResults
    .filter(result => result.note) // 确保笔记存在
    .map(result => ({
      id: result.id,
      type: 'note',
      title: result.note.title,
      preview: result.preview,
      score: result.score,
      matchType: result.matchType,
      tags: []
    }))
  results.push(...noteResults)

  // 2. 语义搜索
  if (useSemanticSearch.value) {
    const semanticResults = await searchNotesBySemantic(query)
    mergeResults(results, semanticResults)
  }

  // 3. 标签过滤
  if (selectedTags.value.length > 0) {
    await filterResultsByTags(results)
  }

  // 4. 聊天搜索
  if (includeChats.value) {
    const chatResults = await searchRelatedChats(query)
    results.push(...chatResults)
  }

  return sortResults(results)
}

const searchNotesBySemantic = async (query) => {
  try {
    const semanticResults = await window.electronAPI.searchSimilarNotes(query, 10)
    return semanticResults.map(([note, score]) => ({
      id: note.metadata.noteId,
      type: 'note',
      title: noteStore.noteTreeMap[note.metadata.noteId]?.title,
      preview: note.pageContent,
      score: 1 - score,
      matchType: 'semantic',
      tags: []
    }))
  } catch (error) {
    console.error('语义搜索失败:', error)
    return []
  }
}

const mergeResults = (existingResults, newResults) => {
  for (const newResult of newResults) {
    const existingIndex = existingResults.findIndex(r => r.id === newResult.id)
    if (existingIndex === -1) {
      existingResults.push(newResult)
    } else {
      const existing = existingResults[existingIndex]
      existing.score = Math.max(existing.score, newResult.score)
      existing.matchType = existing.matchType === newResult.matchType 
        ? existing.matchType 
        : 'both'
    }
  }
}

const filterResultsByTags = async (results) => {
  for (const result of results) {
    if (result.type === 'note') {
      const noteTags = await tagStore.getTagsForNote(result.id)
      result.tags = noteTags
      if (!noteTags.some(tag => selectedTags.value.includes(tag.id))) {
        result.score = 0
      }
    }
  }
}

const searchRelatedChats = async (query) => {
  const results = []
  
  // 关键词搜索
  const allChats = docChatStore.docChats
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

  // 语义搜索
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

const calculateChatMatchScore = (chat, query) => {
  const titleMatch = chat.title.toLowerCase().includes(query.toLowerCase())
  const contentMatch = chat.messages.some(msg => 
    msg.content.toLowerCase().includes(query.toLowerCase())
  )
  return titleMatch ? 0.7 : (contentMatch ? 0.4 : 0)
}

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

const sortResults = (results) => {
  return results
    .filter(result => result.score > 0)
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'note' ? -1 : 1
      if (b.score !== a.score) return b.score - a.score
      return a.title.localeCompare(b.title)
    })
}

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

const openNote = async (result) => {
  await noteStore.openNoteById(result.id)
  router.push(`/note/${result.id}`)
  emit('update:modelValue', false)
}

const openChat = (result) => {
  docChatStore.setCurrentDocChat(result.id)
  emit('update:modelValue', false)
}

const handleClose = () => {
  searchQuery.value = ''
  searchResults.value = []
  hasSearched.value = false
  useSemanticSearch.value = false
  selectedTags.value = []
  emit('update:modelValue', false)
}

const handleOpened = () => {
  nextTick(() => {
    searchInput.value?.focus()
  })
}

// Lifecycle hooks
onMounted(() => {
  console.log("挂载搜索组件")
})

// Watchers
watch(() => props.modelValue, async (newValue) => {
  console.log("搜索框打开状态变化", newValue)
  if (newValue) {
    // 每次打开搜索框时重新索引
    await searchStore.reindexUpdatedNotes()
    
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

.search-status {
  margin: 12px 0;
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

.result-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.result-title {
  font-size: 16px;
  font-weight: bold;
  color: var(--el-text-color-primary);
}

.result-meta {
  display: flex;
  gap: 8px;
  align-items: center;
}

.result-match-type {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.result-score {
  font-size: 12px;
  color: var(--el-text-color-secondary);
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
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.result-tags {
  margin-top: 8px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.tag-select {
  width: 240px;
}

.no-results {
  text-align: center;
  padding: 40px;
  color: var(--el-text-color-secondary);
}

:deep(.highlight) {
  background-color: var(--el-color-warning-light-9);
  padding: 0 2px;
  border-radius: 2px;
  font-weight: bold;
}
</style>
