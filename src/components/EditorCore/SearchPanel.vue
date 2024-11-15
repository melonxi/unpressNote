<template>
  <div class="search-panel" v-show="isVisible">
    <div class="search-controls">
      <div class="search-input-group">
        <el-input
          v-model="searchQuery"
          placeholder="搜索内容..."
          @input="handleSearch"
          @keydown.enter="findNext"
          @keydown.shift.enter="findPrevious"
          ref="searchInput"
        >
          <template #prefix>
            <el-icon><Search /></el-icon>
          </template>
        </el-input>
        <el-input
          v-if="showReplace"
          v-model="replaceQuery"
          placeholder="替换为..."
          @keydown.enter="replaceNext"
        >
          <template #prefix>
            <el-icon><Edit /></el-icon>
          </template>
        </el-input>
      </div>
      
      <div class="search-actions">
        <span class="search-stats" v-if="totalMatches > 0">
          {{ currentMatchIndex + 1 }}/{{ totalMatches }}
        </span>
        <el-button-group>
          <el-button @click="findPrevious" :disabled="!hasMatches">
            <el-icon><ArrowUp /></el-icon>
          </el-button>
          <el-button @click="findNext" :disabled="!hasMatches">
            <el-icon><ArrowDown /></el-icon>
          </el-button>
        </el-button-group>
        <el-button @click="toggleReplace">
          {{ showReplace ? '隐藏替换' : '显示替换' }}
        </el-button>
        <el-button @click="close">
          <el-icon><Close /></el-icon>
        </el-button>
      </div>
    </div>

    <div class="replace-controls" v-if="showReplace">
      <el-button @click="replaceNext" :disabled="!hasMatches">
        替换
      </el-button>
      <el-button @click="replaceAll" :disabled="!hasMatches">
        全部替换
      </el-button>
    </div>

    <div class="search-results" v-if="hasMatches">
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

<script setup>
import { ref, computed, watch, nextTick, onUnmounted } from 'vue'
import { Search, Edit, ArrowUp, ArrowDown, Close } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'

const props = defineProps({
  editor: {
    type: Object,
    required: true
  },
  isVisible: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close'])

const searchQuery = ref('')
const replaceQuery = ref('')
const showReplace = ref(false)
const matches = ref([])
const currentMatchIndex = ref(-1)
const searchInput = ref(null)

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
const handleSearch = () => {
  if (!searchQuery.value) {
    props.editor.commands.updateSearch('')
    matches.value = []
    currentMatchIndex.value = -1
    return
  }

  props.editor.commands.updateSearch(searchQuery.value)
  
  // Get matches from the search-highlight plugin
  const searchState = props.editor.view.state.plugins.find(
    plugin => plugin.key.startsWith('search-highlight$')
  )?.getState(props.editor.view.state)

  if (searchState) {
    matches.value = searchState.matches
    currentMatchIndex.value = matches.value.length > 0 ? 0 : -1
    if (currentMatchIndex.value >= 0) {
      highlightMatch(currentMatchIndex.value)
    }
  }
}

// 高亮当前匹配
const highlightMatch = (index) => {
  if (!matches.value[index]) return
  
  const match = matches.value[index]
  props.editor.chain()
    .focus()
    .setTextSelection({ from: match.from, to: match.to })
    .scrollIntoView()
    .run()

  // Add active class to current match
  const decorations = props.editor.view.state.plugins.find(
    plugin => plugin.key.startsWith('search-highlight$')
  )?.getState(props.editor.view.state).decorations

  if (decorations) {
    decorations.find(match.from, match.to).forEach(decoration => {
      decoration.type.attrs.class = `${decoration.type.attrs.class} search-highlight-active`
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
const jumpToMatch = (index) => {
  currentMatchIndex.value = index
  highlightMatch(index)
}

// 切换替换面板
const toggleReplace = () => {
  showReplace.value = !showReplace.value
}

// 关闭搜索面板
const close = () => {
  emit('close')
}

// 在组件卸载时清除高亮
onUnmounted(() => {
  if (props.editor) {
    props.editor.commands.updateSearch('')
  }
})
</script>

<style scoped>
.search-panel {
  position: absolute;
  top: 80px;
  right: 0;
  width: 300px;
  max-height: 80vh;
  background-color: rgba(var(--background-color-page), 0.95);
  border-left: 1px solid var(--el-border-color-lighter);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
  z-index: 1000;
  border-radius: 8px;
  backdrop-filter: blur(50px);
  display: flex;
  flex-direction: column;
}

.search-controls {
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.search-input-group {
  margin-bottom: 8px;
}

.search-input-group .el-input + .el-input {
  margin-top: 8px;
}

.search-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.search-stats {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.replace-controls {
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  display: flex;
  gap: 8px;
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
  background-color: rgba(255, 213, 0, 0.4);
  border-radius: 2px;
}

:deep(.search-highlight-active) {
  background-color: rgba(255, 213, 0, 0.8);
}
</style>
