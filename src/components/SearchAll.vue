<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="$emit('update:modelValue', false)"
    title=""
    width="70%"
    :close-on-click-modal="true"
    :close-on-press-escape="true"
    :show-close="false"
    :header-height="0"
    @closed="handleClose"
    @opened="handleOpened"
    @click.self="handleOutsideClick"
  >
    <div class="search-container">
      <!-- 搜索输入和选项 -->
      <div class="search-header">
        <div class="search-row">
          <el-select
            v-model="selectedTags"
            multiple
            collapse-tags
            filterable
            placeholder="选择或输入标签过滤"
            class="tag-select"
          >
            <el-option
              v-for="tag in filteredTags"
              :key="tag.id"
              :label="tag.name"
              :value="tag.id"
            />
          </el-select>

          <el-input
            ref="searchInput"
            v-model="searchQuery"
            placeholder="输入搜索关键词"
            clearable
            @keyup.enter="handleSearch"
          >
            <template #prefix>
              <el-dropdown trigger="click" @command="handleSearchTypeChange">
                <span class="search-type-selector">
                  {{ searchTypeLabel }}
                  <el-icon class="el-icon--right"><arrow-down /></el-icon>
                </span>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item command="all">搜索全部</el-dropdown-item>
                    <el-dropdown-item command="notes">仅搜索笔记</el-dropdown-item>
                    <el-dropdown-item command="chats">仅搜索聊天</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </template>
            <template #append>
              <el-tooltip
                :content="useSemanticSearch ? '已开启语义搜索' : '已开启关键词搜索'"
                placement="left"
              >
                <el-switch
                  v-model="useSemanticSearch"
                  class="semantic-switch"
                  inline-prompt
                  :active-icon="DatabaseSearch"
                  :inactive-icon="Search"
                  size="small"
                />
              </el-tooltip>
              <div class="divider-line"></div>
              <el-button @click="handleSearch" :loading="isSearching">
                <find theme="outline"/>
              </el-button>
            </template>
          </el-input>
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
          <el-tab-pane
            label="笔记"
            name="notes"
            v-if="searchType !== 'chats'"
          >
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
          <el-tab-pane
            label="聊天"
            name="chats"
            v-if="searchType !== 'notes'"
          >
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

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import { Search, DatabaseSearch, Find } from '@icon-park/vue-next'
import { ArrowDown } from '@element-plus/icons-vue'
import { useNoteStore, useTagStore, useDocChatStore, useSearchStore } from '@/store'
import type { TagRecord } from '@/store/tagStore'
import type { DocChatRecord } from '@/store/docChatStore'
import { useRouter } from 'vue-router'
import { ElMessage, type InputInstance } from 'element-plus'

type SearchType = 'all' | 'notes' | 'chats'
type SearchTab = 'notes' | 'chats'

interface NoteSearchResult {
  id: string
  type: 'note'
  title: string
  preview: string
  score: number
  matchType: string
  tags: TagRecord[]
}

interface ChatSearchResult {
  id: string
  type: 'chat'
  title: string
  preview: string
  score: number
}

type SearchResult = NoteSearchResult | ChatSearchResult

interface SemanticDocument {
  metadata?: {
    noteId?: string
    chatId?: string
  }
  pageContent?: string
}

type SemanticSearchResult = [SemanticDocument, number]

function isSemanticSearchResult(value: unknown): value is SemanticSearchResult {
  return Array.isArray(value)
    && value.length >= 2
    && typeof value[0] === 'object'
    && value[0] !== null
    && typeof value[1] === 'number'
}

function isNoteSearchResult(result: SearchResult): result is NoteSearchResult {
  return result.type === 'note'
}

function isChatSearchResult(result: SearchResult): result is ChatSearchResult {
  return result.type === 'chat'
}

// Props and emits
const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

// Store instances
const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const searchStore = useSearchStore()
const router = useRouter()

// Refs
const searchInput = ref<InputInstance | null>(null)
const searchQuery = ref('')
const searchResults = ref<SearchResult[]>([])
const hasSearched = ref(false)
const isSearching = ref(false)
const activeTab = ref<SearchTab>('notes')
const useSemanticSearch = ref(false)
const includeChats = ref(true)
const selectedTags = ref<number[]>([])

// Computed
const tags = computed(() => tagStore.tags)
const noteResults = computed(() =>
  searchResults.value.filter(isNoteSearchResult)
)
const chatResults = computed(() =>
  searchResults.value.filter(isChatSearchResult)
)
const isIndexing = computed(() => searchStore.isIndexing)

// 新增的搜索类型相关代码
const searchType = ref<SearchType>('all')
const searchTypeLabel = computed(() => {
  const types = {
    all: '搜索全部',
    notes: '仅搜索笔记',
    chats: '仅搜索聊天'
  }
  return types[searchType.value]
})

const handleSearchTypeChange = (type: SearchType) => {
  searchType.value = type
  includeChats.value = type === 'all' || type === 'chats'
  // 根据搜索类型自动切换标签页
  if (type === 'notes') {
    activeTab.value = 'notes'
  } else if (type === 'chats') {
    activeTab.value = 'chats'
  }
}

// 新增的标签过滤相关代码
const tagFilterKeyword = ref('')
const filteredTags = computed(() => {
  if (!tagFilterKeyword.value) return tags.value
  return tags.value.filter(tag =>
    tag.name.toLowerCase().includes(tagFilterKeyword.value.toLowerCase())
  )
})

// Methods
const handleSearch = async () => {
  if (!searchQuery.value.trim() && selectedTags.value.length === 0) {
    ElMessage.warning('请输入搜索关键词或选择标签')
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

const performSearch = async (query: string): Promise<SearchResult[]> => {
  const results: SearchResult[] = []

  if (query.trim()) {
    // 1. 基础搜索
    const searchResults = await searchStore.search(query, { limit: 20 })
    const resolvedResults = await Promise.all(searchResults)
    const noteResults: NoteSearchResult[] = []
    for (const result of resolvedResults) {
      if (!result.note) continue
      noteResults.push({
        id: result.id,
        type: 'note',
        title: result.note.title,
        preview: result.preview,
        score: result.score,
        matchType: result.matchType,
        tags: [],
      })
    }
    results.push(...noteResults)

    // 2. 语义搜索
    if (useSemanticSearch.value) {
      const semanticResults = await searchNotesBySemantic(query)
      mergeResults(results, semanticResults)
    }
  } else if (selectedTags.value.length > 0) {
    // 仅标签搜索：获取所有笔记并按标签过滤
    const allNotes = Object.values(noteStore.noteTreeMap)
    for (const note of allNotes) {
      results.push({
        id: note.id,
        type: 'note',
        title: note.title,
        preview: '',
        score: 1, // 给予相同的分数
        matchType: 'tag',
        tags: []
      })
    }
  }

  // 3. 标签过滤
  if (selectedTags.value.length > 0) {
    await filterResultsByTags(results)
  }

  // 4. 聊天搜索（仅在有查询词时执行）
  if (includeChats.value && query.trim()) {
    const chatResults = await searchRelatedChats(query)
    results.push(...chatResults)
  }

  return sortResults(results)
}

const searchNotesBySemantic = async (query: string): Promise<NoteSearchResult[]> => {
  try {
    const response = await window.electronAPI.searchSimilarNotes(query, 10)
    if (!Array.isArray(response)) return []

    return response
      .filter(isSemanticSearchResult)
      .flatMap(([note, score]) => {
        const noteId = note.metadata?.noteId
        if (!noteId) return []

        return [{
          id: noteId,
          type: 'note' as const,
          title: noteStore.noteTreeMap[noteId]?.title || '未命名笔记',
          preview: note.pageContent || '',
          score: 1 - score,
          matchType: 'semantic',
          tags: [],
        }]
      })
  } catch (error) {
    console.error('语义搜索失败:', error)
    return []
  }
}

const mergeResults = (existingResults: SearchResult[], newResults: SearchResult[]) => {
  for (const newResult of newResults) {
    const existingIndex = existingResults.findIndex(r => r.id === newResult.id)
    if (existingIndex === -1) {
      existingResults.push(newResult)
    } else {
      const existing = existingResults[existingIndex]
      if (existing && isNoteSearchResult(existing) && isNoteSearchResult(newResult)) {
        existing.score = Math.max(existing.score, newResult.score)
        existing.matchType = existing.matchType === newResult.matchType
          ? existing.matchType
          : 'both'
      }
    }
  }
}

const filterResultsByTags = async (results: SearchResult[]) => {
  for (const result of results) {
    if (result.type === 'note') {
      const noteTags = await tagStore.getTagsForNote(result.id)
      result.tags = noteTags

      // 检查笔记是否包含所有选中的标签
      const hasAllSelectedTags = selectedTags.value.every(selectedTagId =>
        noteTags.some(tag => tag.id === selectedTagId)
      )

      // 如果不包含所有选中的标签，将分数设为0（这样会在sortResults中被过滤掉）
      if (!hasAllSelectedTags) {
        result.score = 0
      }
    }
  }
}

const searchRelatedChats = async (query: string): Promise<ChatSearchResult[]> => {
  const results: ChatSearchResult[] = []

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
      const response = await window.electronAPI.searchSimilarChats(query, 5)
      const semanticResults = Array.isArray(response) ? response.filter(isSemanticSearchResult) : []
      for (const [chat, score] of semanticResults) {
        const chatId = chat.metadata?.chatId
        if (!chatId) continue
        results.push({
          id: chatId,
          type: 'chat',
          title: docChatStore.docChats.find(c => c.id === chatId)?.title || '未命名聊天',
          preview: chat.pageContent || '',
          score: 1 - score
        })
      }
    } catch (error) {
      console.error('聊天语义搜索失败:', error)
    }
  }

  return results
}

const calculateChatMatchScore = (chat: DocChatRecord, query: string): number => {
  const titleMatch = chat.title.toLowerCase().includes(query.toLowerCase())
  const contentMatch = chat.messages.some(msg =>
    msg.content.toLowerCase().includes(query.toLowerCase())
  )
  return titleMatch ? 0.7 : (contentMatch ? 0.4 : 0)
}

const generateChatPreview = (chat: DocChatRecord, query: string): string => {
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

const sortResults = (results: SearchResult[]): SearchResult[] => {
  return results
    .filter(result => result.score > 0)
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'note' ? -1 : 1
      if (b.score !== a.score) return b.score - a.score
      return a.title.localeCompare(b.title)
    })
}

const getNotePath = (noteId: string): string => {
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

const openNote = async (result: NoteSearchResult) => {
  await noteStore.openNoteById(result.id)
  router.push(`/note/${result.id}`)
  emit('update:modelValue', false)
}

const openChat = (result: ChatSearchResult) => {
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

// 添加点击外部关闭的处理函数
const handleOutsideClick = () => {
  emit('update:modelValue', false)
}

// Lifecycle hooks
onMounted(() => {
  //console.log("挂载搜索组件")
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
  padding: 0;
}

.search-header {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.search-row {
  display: flex;
  gap: 12px;
  align-items: center;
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
  width: 200px;
  flex-shrink: 0;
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

/* 新增和修改的样式 */
.search-type-selector {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  padding: 0 8px;
  color: var(--el-text-color-regular);
  user-select: none;
}

.semantic-switch {
  margin: 0 8px;
}

.divider-line {
  width: 1px;
  height: 16px;
  background-color: var(--el-border-color);
  margin: 0 4px;
}

:deep(.el-input-group__append) {
  display: flex;
  align-items: center;
  padding: 0 4px 0 8px;
}

:deep(.el-input-group__append .el-button) {
  margin: 0;
  border-radius: 0 4px 4px 0;
  height: 100%;
}

.el-dialog__header {
    padding: 0;
}

</style>
