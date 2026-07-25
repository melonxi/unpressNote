<template>
  <div class="search-panel" v-show="isVisible">
    <div class="search-controls">
      <div class="search-input-group">
        <div class="inputs-container">
          <div class="search-input-wrapper">
            <el-input
              v-model="searchQuery"
              placeholder="搜索内容..."
              @keydown.enter="handleSearch"
              @keydown.shift.enter="findPrevious"
              ref="searchInput"
            >
              <template #prefix>
                <search-icon theme="outline" />
              </template>
            </el-input>
          </div>
          <div class="replace-input-wrapper" v-if="showReplace">
            <el-input
              v-model="replaceQuery"
              placeholder="替换为..."
              @keydown.enter="replaceNext"
            >
              <template #prefix>
                <edit-icon theme="outline" />
              </template>
            </el-input>
          </div>
        </div>

        <div class="controls-container">
          <div class="buttons-container">
            <el-button class="toggle-replace-button" @click="toggleReplace">
              <switch-icon theme="outline" />
            </el-button>
            <el-button class="close-button" @click="close">
              <close-icon theme="outline" />
            </el-button>
          </div>
          <div class="replace-controls" v-if="showReplace">
            <el-button @click="replaceNext" :disabled="!hasMatches">
              当前
            </el-button>
            <el-button @click="replaceAll" :disabled="!hasMatches">
              全部
            </el-button>
          </div>
        </div>
      </div>

      <div class="actions-container">
        <div class="search-actions">
          <span class="search-stats" v-if="totalMatches > 0">
            {{ currentMatchIndex + 1 }}/{{ totalMatches }}
          </span>
          <el-button-group>
            <el-button @click="findPrevious" :disabled="!hasMatches" class="nav-button">
              <up-icon theme="outline" />
            </el-button>
            <el-button @click="findNext" :disabled="!hasMatches" class="nav-button">
              <down-icon theme="outline" />
            </el-button>
          </el-button-group>
          <div class="flex-spacer"></div>
          <el-button
            @click="showSearchResults = !showSearchResults"
            :class="{ 'is-active': showSearchResults }"
            class="nav-button"
          >
            <preview-open v-if="showSearchResults" theme="outline" />
            <preview-close-one v-else theme="outline" />
          </el-button>
        </div>
      </div>
    </div>

    <div class="search-results" v-if="hasMatches && showSearchResults">
      <div
        v-for="(match, index) in matches"
        :key="index"
        class="search-result-item"
        :class="{ active: index === currentMatchIndex }"
        @click="jumpToMatch(index)"
      >
        <div class="match-context">
          <span class="context-before">{{ match.before }}</span>
          <span class="match-text">{{ match.text }}</span>
          <span class="context-after">{{ match.after }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onUnmounted } from 'vue'
import type { Editor } from '@tiptap/core'
import type { InputInstance } from 'element-plus'
import {
  searchHighlightPluginKey,
  type SearchHighlightState,
  type SearchMatch,
} from './extensions/SearchHighlight'
import {
  Search as SearchIcon,
  Edit as EditIcon,
  ArrowUp as UpIcon,
  ArrowDown as DownIcon,
  Close as CloseIcon,
  Switch as SwitchIcon,
  PreviewCloseOne,
  PreviewOpen
} from '@icon-park/vue-next'
import { ElMessage } from 'element-plus'

const props = defineProps<{
  editor: Editor
  isVisible?: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const searchQuery = ref('')
const replaceQuery = ref('')
const showReplace = ref(false)
const matches = ref<SearchMatch[]>([])
const currentMatchIndex = ref(-1)
const searchInput = ref<InputInstance | null>(null)
const showSearchResults = ref(true)

// 计算属性
const totalMatches = computed(() => matches.value.length)
const hasMatches = computed(() => totalMatches.value > 0)

// 在面板显示时自动聚焦搜索输入框
watch(() => props.isVisible, (newVal) => {
  if (newVal) {
    nextTick(() => {
      searchInput.value?.focus()
    })
  }
})

// 搜索逻辑
function getSearchState(): SearchHighlightState | undefined {
  return searchHighlightPluginKey.getState(props.editor.view.state)
}

function hasDecorationType(value: unknown): value is {
  type: { attrs: { class?: string } }
} {
  return typeof value === 'object'
    && value !== null
    && 'type' in value
    && typeof value.type === 'object'
    && value.type !== null
    && 'attrs' in value.type
    && typeof value.type.attrs === 'object'
    && value.type.attrs !== null
}

const handleSearch = () => {
  if (!searchQuery.value) {
    props.editor.commands.updateSearch('')
    matches.value = []
    currentMatchIndex.value = -1
    return
  }

  props.editor.commands.updateSearch(searchQuery.value)

  // Get matches from the search-highlight plugin
  const searchState = getSearchState()

  if (searchState) {
    matches.value = searchState.matches
    currentMatchIndex.value = matches.value.length > 0 ? 0 : -1
    if (currentMatchIndex.value >= 0) {
      highlightMatch(currentMatchIndex.value)
    }
  }

  // 保持搜索框的焦点
  nextTick(() => {
    searchInput.value?.focus()
  })
}

// 高亮当前匹配
const highlightMatch = (index: number) => {
  if (!matches.value[index]) return

  const match = matches.value[index]
  props.editor.chain()
    .focus()
    .setTextSelection({ from: match.from, to: match.to })
    .scrollIntoView()
    .run()

  // Add active class to current match
  const decorations = getSearchState()?.decorations

  if (decorations) {
    decorations.find(match.from, match.to).forEach(decoration => {
      if (hasDecorationType(decoration)) {
        decoration.type.attrs.class = `${decoration.type.attrs.class || ''} search-highlight-active`.trim()
      }
    })
  }
}

// 查找下一个
const findNext = () => {
  if (!hasMatches.value) return

  currentMatchIndex.value = (currentMatchIndex.value + 1) % totalMatches.value
  highlightMatch(currentMatchIndex.value)
}

// 查找上一个
const findPrevious = () => {
  if (!hasMatches.value) return

  currentMatchIndex.value = currentMatchIndex.value <= 0
    ? totalMatches.value - 1
    : currentMatchIndex.value - 1
  highlightMatch(currentMatchIndex.value)
}

// 替换当前匹配
const replaceNext = () => {
  if (!hasMatches.value || currentMatchIndex.value === -1) return

  const match = matches.value[currentMatchIndex.value]
  props.editor
    .chain()
    .focus()
    .setTextSelection({ from: match.from, to: match.to })
    .deleteSelection()
    .insertContent(replaceQuery.value)
    .run()

  // 更新搜索结果
  handleSearch()
}

// 替换所有匹配
const replaceAll = async () => {
  if (!hasMatches.value) return

  const count = totalMatches.value
  for (let i = matches.value.length - 1; i >= 0; i--) {
    const match = matches.value[i]
    props.editor
      .chain()
      .focus()
      .setTextSelection({ from: match.from, to: match.to })
      .deleteSelection()
      .insertContent(replaceQuery.value)
      .run()
  }

  ElMessage.success(`已替换 ${count} 处匹配`)
  handleSearch()
}

// 跳转到指定匹配
const jumpToMatch = (index: number) => {
  currentMatchIndex.value = index
  highlightMatch(index)
}

// 切换替换面板
const toggleReplace = () => {
  showReplace.value = !showReplace.value
}

// 关闭搜索面板
const close = () => {
  // 清空搜索状态
  searchQuery.value = ''
  replaceQuery.value = ''
  showReplace.value = false
  matches.value = []
  currentMatchIndex.value = -1

  // 清除编辑器中的搜索高亮
  props.editor.commands.updateSearch('')
  // 清除编辑器选中
  props.editor.commands.focus()
  // 触发关闭事件
  emit('close')
}

// 在组件卸载时清除高亮
onUnmounted(() => {
  // v3 的 useEditor 在卸载时会先 destroy 编辑器实例，此时 props.editor 引用仍在
  // 但内部 view/state 已为 null，直接访问 .commands 会抛错。用 isDestroyed 守卫。
  if (props.editor && !props.editor.isDestroyed) {
    props.editor.commands.updateSearch('')
  }
})
</script>

<style scoped>
.search-panel {
  margin-right: 16px;
  position: absolute;
  right: 0;
  top: 80px;
  width: 250px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  background-color: var(--background-color-page);
  border: 1px solid var(--el-border-color-lighter);
  box-shadow: 0 2px 12px color-mix(in oklch, var(--foreground) 10%, transparent);
  z-index: 10000;
  border-radius: 8px;
  backdrop-filter: blur(50px);
  background-color: rgba(var(--background-color-page), 0.95);
}

.search-controls {
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.search-input-group {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
}

.inputs-container {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.controls-container {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.buttons-container {
  display: flex;
  flex-direction: row;
  gap: 8px;
}

.close-button {
  padding: 8px;
  border: none;
  background: transparent;
  flex-shrink: 0;
}

.toggle-replace-button {
  padding: 8px;
  flex-shrink: 0;
  white-space: nowrap;
}

.search-input-wrapper,
.replace-input-wrapper {
  width: 100%;
}

.actions-container {
  display: flex;
  align-items: center;
  gap: 12px;
}

.search-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;  /* 确保容器占满宽度 */
}

.replace-controls {
  display: flex;
  gap: 8px;
  white-space: nowrap;
}

.search-stats {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.search-results {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
  max-height: calc(80vh - 200px);
}

.search-result-item {
  padding: 6px 16px;
  cursor: pointer;
  font-size: 13px;
  color: var(--el-text-color-regular);
  transition: all 0.3s;
}

.search-result-item:hover {
  background-color: var(--el-fill-color-light);
  color: var(--el-color-primary);
}

.search-result-item.active {
  background-color: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.match-context {
  font-size: 13px;
  line-height: 1.4;
}

.context-before,
.context-after {
  color: var(--el-text-color-secondary);
}

.match-text {
  color: var(--el-color-primary);
  font-weight: 500;
}

:deep(.search-highlight) {
  background-color: color-mix(in oklch, var(--info) 40%, transparent);
  border-radius: 2px;
}

:deep(.search-highlight-active) {
  background-color: color-mix(in oklch, var(--info) 80%, transparent);
}

.flex-spacer {
  flex: 1;  /* 添加弹性空间，将后面的按钮推到右边 */
}

.is-active {
  background-color: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.nav-button {
  padding: 8px;
}

:deep(.i-icon) {
  width: 1em;
  height: 1em;
}
</style>
