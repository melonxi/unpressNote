<template>
  <div
    class="note-link-popover"
    :style="overlayStyle"
    role="dialog"
    aria-label="链接到笔记"
    @mousedown.stop
  >
    <div class="note-link-popover__header">
      <div>
        <p class="note-link-popover__eyebrow">NOTE LINK</p>
        <p class="note-link-popover__title">链接到笔记</p>
      </div>
      <button type="button" class="note-link-popover__close" aria-label="关闭" @click="cancel">
        ×
      </button>
    </div>

    <div class="note-link-popover__search">
      <Search aria-hidden="true" />
      <input
        ref="inputRef"
        v-model="query"
        placeholder="按标题搜索笔记"
        @keydown.down.prevent="moveSelection(1)"
        @keydown.up.prevent="moveSelection(-1)"
        @keydown.enter.prevent="confirmSelected"
        @keydown.esc="cancel"
      />
    </div>

    <div v-if="results.length" class="note-link-popover__results" role="listbox">
      <button
        v-for="(note, index) in results"
        :key="note.id"
        type="button"
        class="note-link-result"
        :class="{ 'is-selected': selectedIndex === index }"
        role="option"
        :aria-selected="selectedIndex === index"
        @mouseenter="selectedIndex = index"
        @click="confirm(note.id)"
      >
        <span class="note-link-result__mark" aria-hidden="true">
          <StickyNote />
        </span>
        <span class="note-link-result__copy">
          <span class="note-link-result__title">{{ note.title || '未命名笔记' }}</span>
          <span>{{ formatUpdatedAt(note.updated_at) }}</span>
        </span>
        <span v-if="note.id === noteStore.currentNoteId" class="note-link-result__badge">当前</span>
      </button>
    </div>

    <div v-else class="note-link-popover__empty">
      <p>没有找到匹配的笔记</p>
      <span>试试更短的标题关键词</span>
    </div>

    <div class="note-link-popover__footer">
      <span v-if="selectedText">将链接“{{ selectedTextPreview }}”</span>
      <span v-else>↑↓ 选择 · Enter 确认</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Search, StickyNote } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { useNoteStore } from '@/store'

interface OverlayPosition {
  top: number
  left: number
}

const props = withDefaults(defineProps<{
  position?: OverlayPosition
  selectedText?: string
}>(), {
  position: () => ({ top: 0, left: 0 }),
  selectedText: '',
})

const emit = defineEmits<{
  close: []
  confirm: [noteId: string]
}>()

const noteStore = useNoteStore()
const query = ref('')
const selectedIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)

const results = computed(() => {
  const normalizedQuery = query.value.trim().toLocaleLowerCase()
  return Object.values(noteStore.noteTreeMap)
    .filter((note) => !note.is_trash)
    .filter((note) => !normalizedQuery || note.title.toLocaleLowerCase().includes(normalizedQuery))
    .sort((a, b) => {
      if (a.id === noteStore.currentNoteId) return -1
      if (b.id === noteStore.currentNoteId) return 1
      return b.updated_at.localeCompare(a.updated_at)
    })
    .slice(0, 7)
})

watch(results, () => {
  selectedIndex.value = 0
})

const selectedTextPreview = computed(() => (
  props.selectedText.length > 22 ? `${props.selectedText.slice(0, 22)}…` : props.selectedText
))

const overlayStyle = computed<CSSProperties>(() => {
  const editorCore = document.querySelector('.editor-core')
  const editorRect = editorCore?.getBoundingClientRect()
  const boxWidth = 360
  let left = props.position.left
  let transform = 'translateX(-50%)'

  if (left - (boxWidth / 2) < 24) {
    left = 24
    transform = 'translateX(0)'
  } else if (editorRect && left + (boxWidth / 2) > editorRect.width - 24) {
    left = editorRect.width - 24
    transform = 'translateX(-100%)'
  }

  return {
    top: `${props.position.top}px`,
    left: `${left}px`,
    transform,
  }
})

function moveSelection(delta: number): void {
  if (!results.value.length) return
  selectedIndex.value = (selectedIndex.value + delta + results.value.length) % results.value.length
}

function confirmSelected(): void {
  const note = results.value[selectedIndex.value]
  if (note) confirm(note.id)
}

function confirm(noteId: string): void {
  emit('confirm', noteId)
}

function cancel(): void {
  emit('close')
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '最近更新'
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
  }).format(date)
}

onMounted(() => inputRef.value?.focus())
</script>

<style scoped>
.note-link-popover {
  position: absolute;
  z-index: var(--z-dropdown);
  box-sizing: border-box;
  width: min(360px, calc(100% - 32px));
  margin-top: 8px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-hero);
  color: var(--foreground);
}

.note-link-popover__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 7px 8px 8px;
}

.note-link-popover__eyebrow,
.note-link-popover__title {
  margin: 0;
}

.note-link-popover__eyebrow {
  margin-bottom: 2px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 750;
  letter-spacing: 0.12em;
}

.note-link-popover__title {
  font-size: var(--app-text-sm);
  font-weight: 680;
}

.note-link-popover__close {
  display: grid;
  width: 26px;
  height: 26px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
  font-size: var(--app-text-lg);
  line-height: 1;
}

.note-link-popover__close:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.note-link-popover__search {
  display: flex;
  height: var(--component-height);
  align-items: center;
  gap: 7px;
  margin: 2px 7px 6px;
  padding: 0 9px;
  border: 1px solid var(--input);
  border-radius: var(--radius-component);
  color: var(--foreground-subtle);
}

.note-link-popover__search:focus-within {
  border-color: var(--ring);
  box-shadow: 0 0 0 2px var(--foreground-5);
}

.note-link-popover__search input {
  min-width: 0;
  flex: 1;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--foreground);
  font: inherit;
  font-size: var(--app-text-sm);
}

.note-link-popover__results {
  max-height: 310px;
  overflow-y: auto;
}

.note-link-result {
  display: flex;
  width: 100%;
  min-height: 48px;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  text-align: left;
}

.note-link-result:hover,
.note-link-result.is-selected {
  background: var(--foreground-5);
}

.note-link-result__mark {
  display: grid;
  flex: 0 0 31px;
  width: 31px;
  height: 31px;
  place-items: center;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  color: var(--foreground-muted);
}

.note-link-result.is-selected .note-link-result__mark {
  background: var(--foreground);
  color: var(--background);
}

.note-link-result__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
}

.note-link-result__title {
  overflow: hidden;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 620;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-link-result__badge {
  padding: 2px 5px;
  border-radius: 999px;
  background: var(--foreground-5);
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.note-link-popover__empty {
  padding: 24px 16px;
  text-align: center;
}

.note-link-popover__empty p {
  margin: 0 0 4px;
  font-size: var(--app-text-sm);
  font-weight: 650;
}

.note-link-popover__empty span,
.note-link-popover__footer {
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
}

.note-link-popover__footer {
  overflow: hidden;
  margin-top: 5px;
  padding: 8px 9px 5px;
  border-top: 1px solid var(--border);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
