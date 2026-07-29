<template>
  <Teleport to="body">
    <Transition name="search-dialog">
      <div
        v-if="modelValue"
        class="search-backdrop"
        @mousedown.self="closeSearch"
      >
        <section
          class="global-search"
          role="dialog"
          aria-modal="true"
          aria-label="全局搜索"
          @keydown="handleKeyDown"
        >
          <header class="global-search__header">
            <div class="search-input-shell">
              <Search class="search-input-shell__icon" aria-hidden="true" />
              <input
                ref="searchInput"
                v-model="searchQuery"
                type="search"
                autocomplete="off"
                spellcheck="false"
                placeholder="搜索笔记、正文与会话…"
                aria-label="搜索笔记、正文与会话"
                :aria-activedescendant="selectedResult ? resultDomId(selectedResult) : undefined"
              />
              <span v-if="isSearching" class="search-spinner" aria-label="正在搜索"></span>
              <button
                v-else-if="searchQuery"
                type="button"
                class="icon-button"
                aria-label="清空搜索"
                title="清空搜索"
                @click="searchQuery = ''"
              >
                <X />
              </button>
              <kbd>Esc</kbd>
            </div>

            <div class="search-controls">
              <div class="search-scope" aria-label="搜索范围">
                <button
                  v-for="scope in searchScopes"
                  :key="scope.value"
                  type="button"
                  :class="{ 'is-active': searchType === scope.value }"
                  :aria-pressed="searchType === scope.value"
                  @click="searchType = scope.value"
                >
                  {{ scope.label }}
                </button>
              </div>

              <div class="search-control-actions">
                <details class="filter-menu">
                  <summary
                    class="control-button"
                    :class="{ 'is-active': selectedTags.length > 0 }"
                  >
                    <Tag />
                    标签
                    <span v-if="selectedTags.length" class="control-count">{{ selectedTags.length }}</span>
                  </summary>
                  <div class="filter-menu__popover">
                    <div class="filter-menu__header">
                      <span>按标签筛选</span>
                      <button
                        v-if="selectedTags.length"
                        type="button"
                        @click="selectedTags = []"
                      >
                        清除
                      </button>
                    </div>
                    <label v-for="tag in tags" :key="tag.id" class="tag-option">
                      <input v-model="selectedTags" type="checkbox" :value="tag.id" />
                      <span>{{ tag.name }}</span>
                    </label>
                    <div v-if="tags.length === 0" class="filter-menu__empty">
                      暂无可用标签
                    </div>
                  </div>
                </details>

                <button
                  v-if="searchType !== 'chats'"
                  type="button"
                  class="control-button"
                  :class="{ 'is-active': useSemanticSearch }"
                  :aria-pressed="useSemanticSearch"
                  title="对笔记使用语义向量召回"
                  @click="useSemanticSearch = !useSemanticSearch"
                >
                  <DatabaseSearch />
                  语义
                </button>
              </div>
            </div>
          </header>

          <div v-if="isIndexing" class="indexing-status" role="status">
            <span class="indexing-status__dot"></span>
            正在更新正文索引，现有结果仍可使用
          </div>

          <main class="global-search__body">
            <div v-if="errorMessage" class="search-state">
              <span class="search-state__mark is-error">!</span>
              <strong>搜索暂时不可用</strong>
              <p>{{ errorMessage }}</p>
              <button type="button" @click="runSearch">重试</button>
            </div>

            <div v-else-if="!hasSearchIntent" class="search-state search-state--idle">
              <span class="search-state__mark"><Search /></span>
              <strong>从所有知识中查找</strong>
              <p>输入标题、正文片段或会话主题。使用 ↑↓ 选择结果，Enter 打开。</p>
              <div class="search-starters">
                <button
                  v-for="starter in starterQueries"
                  :key="starter"
                  type="button"
                  @click="searchQuery = starter"
                >
                  {{ starter }}
                </button>
              </div>
            </div>

            <div v-else-if="!isSearching && searchResults.length === 0" class="search-state">
              <span class="search-state__mark"><Search /></span>
              <strong>没有找到“{{ searchQuery || '所选标签' }}”</strong>
              <p>
                {{ searchType === 'chats'
                  ? '试试更短的关键词或切换搜索范围。'
                  : '试试更短的关键词、切换搜索范围，或开启笔记语义搜索。' }}
              </p>
              <button
                v-if="searchType !== 'chats' && !useSemanticSearch && searchQuery"
                type="button"
                @click="useSemanticSearch = true"
              >
                开启语义搜索
              </button>
            </div>

            <template v-else>
              <div class="results-summary">
                <div>
                  <span>{{ searchResults.length }} 个结果</span>
                  <span v-if="searchDuration !== null">· {{ searchDuration }}ms</span>
                </div>
                <span>{{ resultScopeSummary }}</span>
              </div>

              <div
                ref="resultList"
                class="search-result-list"
                role="listbox"
                aria-label="搜索结果"
              >
                <button
                  v-for="(result, index) in searchResults"
                  :id="resultDomId(result)"
                  :key="resultKey(result)"
                  :ref="(element) => setResultRef(element, index)"
                  type="button"
                  class="search-result"
                  :class="{ 'is-selected': selectedIndex === index }"
                  role="option"
                  :aria-selected="selectedIndex === index"
                  @mouseenter="selectedIndex = index"
                  @click="openResult(result)"
                >
                  <span class="search-result__type" aria-hidden="true">
                    <StickyNote v-if="result.type === 'note'" />
                    <MessagesSquare v-else />
                  </span>

                  <span class="search-result__content">
                    <span class="search-result__heading">
                      <span class="search-result__title">
                        <template
                          v-for="(fragment, fragmentIndex) in highlightText(result.title)"
                          :key="fragmentIndex"
                        >
                          <mark v-if="fragment.highlight">{{ fragment.text }}</mark>
                          <template v-else>{{ fragment.text }}</template>
                        </template>
                      </span>
                      <span class="search-result__badges">
                        <span>{{ result.type === 'note' ? matchTypeLabel(result.matchType) : '会话' }}</span>
                        <span v-if="result.type === 'note' && result.occurrences > 1">
                          {{ result.occurrences }} 处
                        </span>
                      </span>
                    </span>

                    <span class="search-result__meta">
                      <template v-if="result.type === 'note'">
                        <span v-if="result.path">{{ result.path }}</span>
                        <span v-if="result.heading">{{ result.heading }}</span>
                        <span>{{ formatUpdatedAt(result.updatedAt) }}</span>
                      </template>
                      <template v-else>
                        <span>{{ result.messageCount }} 条消息</span>
                        <span>{{ formatUpdatedAt(result.updatedAt) }}</span>
                      </template>
                    </span>

                    <span v-if="result.preview" class="search-result__preview">
                      <template
                        v-for="(fragment, fragmentIndex) in highlightText(result.preview)"
                        :key="fragmentIndex"
                      >
                        <mark v-if="fragment.highlight">{{ fragment.text }}</mark>
                        <template v-else>{{ fragment.text }}</template>
                      </template>
                    </span>

                    <span
                      v-if="result.type === 'note' && result.tags.length"
                      class="search-result__tags"
                    >
                      <span v-for="tag in result.tags" :key="tag.id">{{ tag.name }}</span>
                    </span>
                  </span>

                  <span class="search-result__open">
                    <span>{{ Math.round(result.score * 100) }}%</span>
                    <ArrowRight />
                  </span>
                </button>
              </div>
            </template>
          </main>

          <footer class="global-search__footer">
            <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
            <span><kbd>Enter</kbd> 打开</span>
            <span v-if="searchType !== 'chats'">正文结果会定位到匹配位置</span>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { ArrowRight, DatabaseSearch, MessagesSquare, Search, StickyNote, Tag, X } from 'lucide-vue-next'
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type ComponentPublicInstance,
} from 'vue'
import { debounce } from 'lodash'
import { useRouter } from 'vue-router'
import { useDocChatStore, useLayoutStore, useNoteStore, useSearchStore, useTagStore } from '@/store'
import type { TagRecord } from '@/store/tagStore'
import type { DocChatRecord } from '@/store/docChatStore'
import type { SearchMatchType } from '@/store/searchStore'
import { buildMatchPreview } from '@/store/searchStore'
import { queueNoteSearchNavigation } from '@/services/search/searchNavigation'
import { formatUpdatedAt } from '@/utils/datetime'
import emitter from '@/utils/eventBus'

type SearchType = 'all' | 'notes' | 'chats'
type ResultMatchType = SearchMatchType | 'semantic' | 'tag'

interface NoteSearchResult {
  id: string
  type: 'note'
  title: string
  preview: string
  score: number
  matchType: ResultMatchType
  tags: TagRecord[]
  position: number | null
  occurrences: number
  heading: string
  path: string
  updatedAt: string
}

interface ChatSearchResult {
  id: string
  type: 'chat'
  title: string
  preview: string
  score: number
  matchType: 'title' | 'content' | 'semantic'
  messageCount: number
  updatedAt: string
}

type SearchResult = NoteSearchResult | ChatSearchResult

interface SemanticDocument {
  metadata?: {
    noteId?: string
  }
  pageContent?: string
}

type SemanticSearchResult = [SemanticDocument, number]

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const searchStore = useSearchStore()
const layoutStore = useLayoutStore()
const router = useRouter()

const searchInput = ref<HTMLInputElement | null>(null)
const resultList = ref<HTMLElement | null>(null)
const resultRefs = ref<Array<HTMLButtonElement | null>>([])
const searchQuery = ref('')
const searchResults = ref<SearchResult[]>([])
const selectedTags = ref<number[]>([])
const searchType = ref<SearchType>('all')
const useSemanticSearch = ref(false)
const isSearching = ref(false)
const errorMessage = ref('')
const selectedIndex = ref(0)
const searchDuration = ref<number | null>(null)
let searchRequestId = 0

const tags = computed(() => tagStore.tags)
const isIndexing = computed(() => searchStore.isIndexing)
const hasSearchIntent = computed(() => Boolean(searchQuery.value.trim() || selectedTags.value.length))
const selectedResult = computed(() => searchResults.value[selectedIndex.value] ?? null)
const resultScopeSummary = computed(() => {
  const notes = searchResults.value.filter((result) => result.type === 'note').length
  const chats = searchResults.value.length - notes
  if (searchType.value === 'notes') return `${notes} 篇笔记`
  if (searchType.value === 'chats') return `${chats} 个会话`
  return `${notes} 篇笔记 · ${chats} 个会话`
})

const searchScopes: Array<{ value: SearchType; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'notes', label: '笔记' },
  { value: 'chats', label: '会话' },
]

const starterQueries = ['设计原则', '研究流程', '待办任务']

function isSemanticSearchResult(value: unknown): value is SemanticSearchResult {
  return Array.isArray(value)
    && value.length >= 2
    && typeof value[0] === 'object'
    && value[0] !== null
    && typeof value[1] === 'number'
}

function resultKey(result: SearchResult): string {
  return `${result.type}-${result.id}`
}

function resultDomId(result: SearchResult): string {
  return `global-search-${result.type}-${result.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

function setResultRef(element: Element | ComponentPublicInstance | null, index: number): void {
  resultRefs.value[index] = element instanceof HTMLButtonElement ? element : null
}

function matchTypeLabel(matchType: ResultMatchType): string {
  return ({
    title: '标题',
    content: '正文',
    both: '标题 + 正文',
    semantic: '语义',
    tag: '标签',
  })[matchType]
}

function normalizeSemanticScore(distance: number): number {
  return Math.max(0.45, Math.min(0.92, 1 - distance))
}

function getNotePath(noteId: string): string {
  const path: string[] = []
  let current = noteStore.noteTreeMap[noteId]
  const visited = new Set<string>()

  while (current && String(current.parent_id) !== '0' && !visited.has(current.id)) {
    visited.add(current.id)
    const parent = noteStore.noteTreeMap[String(current.parent_id)]
    if (!parent) break
    path.unshift(parent.title)
    current = parent
  }
  return path.join(' / ')
}

async function buildTagOnlyResults(): Promise<NoteSearchResult[]> {
  return Promise.all(
    Object.values(noteStore.noteTreeMap)
      .filter((note) => !note.is_trash)
      .map(async (note): Promise<NoteSearchResult> => {
        const content = await noteStore.getNoteContent(note.id)
        const preview = buildMatchPreview(content, '')
        return {
          id: note.id,
          type: 'note',
          title: note.title,
          preview: preview.preview,
          score: 0.7,
          matchType: 'tag',
          tags: [],
          position: null,
          occurrences: 0,
          heading: '',
          path: getNotePath(note.id),
          updatedAt: note.updated_at,
        }
      }),
  )
}

async function searchNotes(query: string): Promise<NoteSearchResult[]> {
  const results: NoteSearchResult[] = query
    ? (await searchStore.search(query, { limit: 30 })).flatMap((result) => {
        if (!result.note) return []
        return [{
          id: result.id,
          type: 'note' as const,
          title: result.note.title,
          preview: result.preview,
          score: result.matchType === 'both' ? 1 : result.score,
          matchType: result.matchType,
          tags: [],
          position: result.position,
          occurrences: result.occurrences,
          heading: result.heading,
          path: getNotePath(result.id),
          updatedAt: result.note.updated_at,
        }]
      })
    : await buildTagOnlyResults()

  if (useSemanticSearch.value && query) {
    try {
      const response = await window.electronAPI.searchSimilarNotes(query, 12)
      if (Array.isArray(response)) {
        for (const value of response.filter(isSemanticSearchResult)) {
          const [document, distance] = value
          const noteId = document.metadata?.noteId
          if (!noteId) continue
          const note = noteStore.noteTreeMap[noteId]
          if (!note || note.is_trash) continue
          const existing = results.find((result) => result.id === noteId)
          if (existing) {
            existing.score = Math.max(existing.score, normalizeSemanticScore(distance))
            continue
          }
          results.push({
            id: noteId,
            type: 'note',
            title: note.title,
            preview: document.pageContent ?? '',
            score: normalizeSemanticScore(distance),
            matchType: 'semantic',
            tags: [],
            position: null,
            occurrences: 0,
            heading: '',
            path: getNotePath(noteId),
            updatedAt: note.updated_at,
          })
        }
      }
    } catch (error) {
      console.warn('Semantic note search is unavailable:', error)
    }
  }

  const taggedResults = await Promise.all(results.map(async (result) => ({
    ...result,
    tags: await tagStore.getTagsForNote(result.id),
  })))

  if (!selectedTags.value.length) return taggedResults
  return taggedResults.filter((result) => (
    selectedTags.value.every((tagId) => result.tags.some((tag) => tag.id === tagId))
  ))
}

function chatMatch(chat: DocChatRecord, query: string): ChatSearchResult | null {
  const normalizedQuery = query.toLocaleLowerCase()
  const titleMatches = chat.title.toLocaleLowerCase().includes(normalizedQuery)
  const message = chat.messages.find((item) => item.content.toLocaleLowerCase().includes(normalizedQuery))
  if (!titleMatches && !message) return null

  // 会话不再生成总结，预览退回第一条消息。
  const content = message?.content ?? chat.messages[0]?.content ?? ''
  const index = content.toLocaleLowerCase().indexOf(normalizedQuery)
  const start = Math.max(0, index - 56)
  const end = index >= 0 ? Math.min(content.length, index + query.length + 56) : Math.min(content.length, 112)

  return {
    id: chat.id,
    type: 'chat',
    title: chat.title,
    preview: `${start > 0 ? '…' : ''}${content.slice(start, end)}${end < content.length ? '…' : ''}`,
    score: titleMatches ? 0.9 : 0.62,
    matchType: titleMatches ? 'title' : 'content',
    messageCount: chat.messages.length,
    updatedAt: chat.updated_at,
  }
}

async function searchChats(query: string): Promise<ChatSearchResult[]> {
  if (!query) return []
  return docChatStore.docChats
    .map((chat) => chatMatch(chat, query))
    .filter((result): result is ChatSearchResult => result !== null)
}

function sortResults(results: SearchResult[]): SearchResult[] {
  return results.sort((a, b) => (
    b.score - a.score
    || b.updatedAt.localeCompare(a.updatedAt)
    || a.title.localeCompare(b.title, 'zh-CN')
  ))
}

async function runSearch(): Promise<void> {
  if (!props.modelValue || !hasSearchIntent.value) {
    searchResults.value = []
    errorMessage.value = ''
    searchDuration.value = null
    return
  }

  const requestId = ++searchRequestId
  const startedAt = performance.now()
  isSearching.value = true
  errorMessage.value = ''

  try {
    const query = searchQuery.value.trim()
    const [notes, chats] = await Promise.all([
      searchType.value === 'chats' ? Promise.resolve([]) : searchNotes(query),
      searchType.value === 'notes' || selectedTags.value.length ? Promise.resolve([]) : searchChats(query),
    ])
    if (requestId !== searchRequestId) return
    searchResults.value = sortResults([...notes, ...chats])
    selectedIndex.value = 0
    resultRefs.value = []
    searchDuration.value = Math.max(1, Math.round(performance.now() - startedAt))
  } catch (error) {
    if (requestId !== searchRequestId) return
    console.error('Global search failed:', error)
    errorMessage.value = error instanceof Error ? error.message : '无法完成本次搜索'
    searchResults.value = []
  } finally {
    if (requestId === searchRequestId) isSearching.value = false
  }
}

const scheduleSearch = debounce(() => {
  void runSearch()
}, 220)

function moveSelection(delta: number): void {
  if (!searchResults.value.length) return
  selectedIndex.value = (selectedIndex.value + delta + searchResults.value.length) % searchResults.value.length
  void nextTick(() => {
    resultRefs.value[selectedIndex.value]?.scrollIntoView({ block: 'nearest' })
  })
}

async function openResult(result: SearchResult): Promise<void> {
  if (result.type === 'chat') {
    docChatStore.setCurrentDocChat(result.id)
    layoutStore.setMode('chat')
    closeSearch()
    return
  }

  const target = {
    noteId: result.id,
    query: searchQuery.value.trim(),
    position: result.position,
  }
  queueNoteSearchNavigation(target)
  layoutStore.setMode('notes')
  await noteStore.openNoteById(result.id)
  await router.push(`/note/${result.id}`)
  closeSearch()
  await nextTick()
  emitter.emit('navigate-to-note-match', target)
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveSelection(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveSelection(-1)
  } else if (event.key === 'Enter' && selectedResult.value) {
    event.preventDefault()
    void openResult(selectedResult.value)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    closeSearch()
  }
}

function closeSearch(): void {
  emit('update:modelValue', false)
}

function resetSearch(): void {
  searchRequestId += 1
  scheduleSearch.cancel()
  searchQuery.value = ''
  searchResults.value = []
  selectedTags.value = []
  searchType.value = 'all'
  useSemanticSearch.value = false
  errorMessage.value = ''
  isSearching.value = false
  searchDuration.value = null
  selectedIndex.value = 0
}

function highlightText(value: string): Array<{ text: string; highlight: boolean }> {
  const query = searchQuery.value.trim()
  if (!query) return [{ text: value, highlight: false }]
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  return value.split(regex)
    .filter(Boolean)
    .map((text) => ({ text, highlight: text.toLocaleLowerCase() === query.toLocaleLowerCase() }))
}

async function prepareSearch(query?: string): Promise<void> {
  await searchStore.reindexUpdatedNotes()
  searchQuery.value = query ?? searchQuery.value
  await nextTick()
  searchInput.value?.focus()
  if (hasSearchIntent.value) scheduleSearch()
}

function handleOpenSearch(payload: { query?: string }): void {
  if (payload.query !== undefined) searchQuery.value = payload.query
  if (props.modelValue) void prepareSearch(payload.query)
}

watch(
  [searchQuery, selectedTags, searchType, useSemanticSearch],
  () => {
    if (props.modelValue) scheduleSearch()
  },
  { deep: true },
)

watch(() => props.modelValue, (open) => {
  if (open) {
    void prepareSearch()
  } else {
    resetSearch()
  }
})

onMounted(() => emitter.on('open-global-search', handleOpenSearch))
onUnmounted(() => {
  scheduleSearch.cancel()
  emitter.off('open-global-search', handleOpenSearch)
})
</script>

<style scoped>
.search-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: min(9vh, 76px) 24px 24px;
  background: var(--overlay);
  backdrop-filter: blur(7px);
}

.global-search {
  display: flex;
  width: min(920px, 100%);
  height: min(720px, calc(100vh - 100px));
  min-height: 480px;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 14px;
  outline: none;
  background: var(--background);
  box-shadow: var(--shadow-hero);
  color: var(--foreground);
}

.global-search__header {
  flex: 0 0 auto;
  padding: 14px 14px 10px;
  border-bottom: 1px solid var(--border);
}

.search-input-shell {
  display: flex;
  height: 48px;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  border: 1px solid var(--input);
  border-radius: var(--radius-overlay);
  background: var(--foreground-2);
  transition:
    border-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}

.search-input-shell:focus-within {
  border-color: var(--ring);
  box-shadow: 0 0 0 3px var(--foreground-5);
}

.search-input-shell__icon {
  flex: 0 0 auto;
  color: var(--foreground-muted);
  font-size: var(--app-text-lg);
}

.search-input-shell input {
  min-width: 0;
  flex: 1;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--foreground);
  font: inherit;
  font-size: var(--app-text-md);
}

.search-input-shell input::placeholder {
  color: var(--foreground-subtle);
}

.search-input-shell input::-webkit-search-cancel-button {
  display: none;
}

kbd {
  display: inline-grid;
  min-width: 22px;
  height: 20px;
  padding: 0 4px;
  place-items: center;
  border: 1px solid var(--border);
  border-radius: var(--radius-component-sm);
  background: var(--foreground-3);
  box-shadow: 0 1px 0 var(--foreground-10);
  color: var(--foreground-subtle);
  font-family: var(--font-sans);
  font-size: var(--app-text-2xs);
}

.icon-button {
  display: grid;
  width: 28px;
  height: 28px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
}

.icon-button:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.search-spinner {
  width: 13px;
  height: 13px;
  border: 2px solid var(--foreground-20);
  border-top-color: var(--foreground);
  border-radius: 50%;
  animation: search-spin 0.7s linear infinite;
}

@keyframes search-spin {
  to { transform: rotate(360deg); }
}

.search-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 10px;
}

.search-scope {
  display: inline-flex;
  padding: 3px;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
}

.search-scope button,
.control-button {
  min-height: 28px;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 620;
}

.search-scope button {
  min-width: 54px;
  padding: 0 10px;
}

.search-scope button:hover,
.search-scope button.is-active {
  background: var(--background);
  box-shadow: var(--shadow-flat);
  color: var(--foreground);
}

.search-control-actions {
  display: flex;
  align-items: center;
  gap: 5px;
}

.control-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  list-style: none;
}

.control-button::-webkit-details-marker {
  display: none;
}

.control-button:hover,
.control-button.is-active,
.filter-menu[open] > .control-button {
  background: var(--foreground-5);
  color: var(--foreground);
}

.control-count {
  display: inline-grid;
  min-width: 16px;
  height: 16px;
  place-items: center;
  border-radius: 999px;
  background: var(--foreground);
  color: var(--background);
  font-size: var(--app-text-2xs);
}

.filter-menu {
  position: relative;
}

.filter-menu__popover {
  position: absolute;
  top: calc(100% + 7px);
  right: 0;
  z-index: var(--z-dropdown);
  width: 220px;
  max-height: 300px;
  padding: 6px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-medium);
}

.filter-menu__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 7px 7px;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-weight: 650;
}

.filter-menu__header button {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-xs);
}

.tag-option {
  display: flex;
  min-height: 34px;
  align-items: center;
  gap: 8px;
  padding: 0 7px;
  border-radius: var(--radius-component-sm);
  cursor: pointer;
  font-size: var(--app-text-sm);
}

.tag-option:hover {
  background: var(--foreground-5);
}

.tag-option input {
  accent-color: var(--foreground);
}

.filter-menu__empty {
  padding: 18px 8px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
  text-align: center;
}

.indexing-status {
  display: flex;
  min-height: 32px;
  flex: 0 0 auto;
  align-items: center;
  gap: 7px;
  padding: 0 18px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in oklab, var(--info) 8%, var(--background));
  color: var(--info-text);
  font-size: var(--app-text-xs);
}

.indexing-status__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--info);
  animation: indexing-pulse 1.2s ease-in-out infinite;
}

@keyframes indexing-pulse {
  50% { opacity: 0.35; }
}

.global-search__body {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}

.results-summary {
  display: flex;
  min-height: 39px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  border-bottom: 1px solid var(--border);
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
}

.results-summary div {
  display: flex;
  gap: 4px;
}

.search-result-list {
  min-height: 0;
  flex: 1;
  padding: 6px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.search-result {
  display: flex;
  width: 100%;
  min-height: 92px;
  align-items: flex-start;
  gap: 11px;
  padding: 11px 12px;
  border: 0;
  border-radius: var(--radius-overlay);
  background: transparent;
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  text-align: left;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}

.search-result:hover,
.search-result.is-selected {
  background: var(--foreground-3);
  box-shadow: inset 0 0 0 1px var(--border);
}

.search-result__type {
  display: grid;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  margin-top: 1px;
  place-items: center;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  color: var(--foreground-muted);
  font-size: var(--app-text-base);
}

.search-result.is-selected .search-result__type {
  background: var(--foreground);
  color: var(--background);
}

.search-result__content {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.search-result__heading {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 9px;
}

.search-result__title {
  overflow: hidden;
  font-size: var(--app-text-sm);
  font-weight: 680;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-result__badges {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 4px;
}

.search-result__badges span,
.search-result__tags span {
  padding: 2px 5px;
  border-radius: 999px;
  background: var(--foreground-5);
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 600;
}

.search-result__meta {
  display: flex;
  gap: 6px;
  overflow: hidden;
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-result__meta span + span::before {
  margin-right: 6px;
  color: var(--foreground-30);
  content: '•';
}

.search-result__preview {
  display: -webkit-box;
  overflow: hidden;
  color: var(--foreground-muted);
  font-size: var(--app-text-sm);
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.search-result mark {
  padding: 0 1px;
  border-radius: 2px;
  background: color-mix(in oklab, var(--info) 20%, transparent);
  color: inherit;
  font-weight: inherit;
}

.search-result__tags {
  display: flex;
  gap: 4px;
  padding-top: 2px;
}

.search-result__open {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 7px;
  padding-top: 7px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-variant-numeric: tabular-nums;
}

.search-state {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  padding: 36px;
  text-align: center;
}

.search-state__mark {
  display: grid;
  width: 44px;
  height: 44px;
  margin-bottom: 13px;
  place-items: center;
  border-radius: 14px;
  background: var(--foreground);
  color: var(--background);
  box-shadow: var(--shadow-medium);
  font-size: var(--app-text-lg);
}

.search-state__mark.is-error {
  background: var(--destructive);
  font-weight: 750;
}

.search-state strong {
  font-size: var(--app-text-md);
  font-weight: 680;
}

.search-state p {
  max-width: 430px;
  margin: 7px 0 16px;
  color: var(--foreground-muted);
  font-size: var(--app-text-sm);
  line-height: 1.6;
}

.search-state > button,
.search-starters button {
  min-height: var(--component-height-sm);
  padding: 0 11px;
  border: 1px solid var(--border);
  border-radius: var(--radius-component);
  background: var(--background);
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 620;
}

.search-state > button:hover,
.search-starters button:hover {
  background: var(--foreground-5);
}

.search-starters {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}

.global-search__footer {
  display: flex;
  min-height: 36px;
  flex: 0 0 auto;
  align-items: center;
  gap: 16px;
  padding: 0 16px;
  border-top: 1px solid var(--border);
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.global-search__footer span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.global-search__footer span:last-child {
  margin-left: auto;
}

.search-dialog-enter-active,
.search-dialog-leave-active {
  transition: opacity var(--duration-base) var(--ease-standard);
}

.search-dialog-enter-active .global-search,
.search-dialog-leave-active .global-search {
  transition:
    transform var(--duration-base) var(--ease-standard),
    opacity var(--duration-base) var(--ease-standard);
}

.search-dialog-enter-from,
.search-dialog-leave-to {
  opacity: 0;
}

.search-dialog-enter-from .global-search,
.search-dialog-leave-to .global-search {
  opacity: 0;
  transform: translateY(-10px) scale(0.985);
}

@media (max-width: 720px) {
  .search-backdrop {
    padding: 12px;
  }

  .global-search {
    height: calc(100vh - 24px);
    min-height: 0;
    border-radius: 10px;
  }

  .search-controls {
    align-items: flex-start;
    flex-direction: column;
  }

  .search-control-actions {
    width: 100%;
    justify-content: flex-end;
  }

  .search-result__open,
  .global-search__footer span:last-child {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .search-spinner,
  .indexing-status__dot {
    animation: none;
  }

  .search-input-shell,
  .search-result,
  .search-dialog-enter-active,
  .search-dialog-leave-active,
  .search-dialog-enter-active .global-search,
  .search-dialog-leave-active .global-search {
    transition: none;
  }
}
</style>
