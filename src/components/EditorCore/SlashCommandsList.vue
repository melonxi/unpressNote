<template>
  <div
    ref="menuRef"
    class="slash-menu"
    tabindex="0"
    role="listbox"
    aria-label="插入内容"
    @keydown="onKeyDown"
  >
    <div class="slash-menu__header">
      <div>
        <p class="slash-menu__eyebrow">INSERT</p>
        <p class="slash-menu__title">插入内容</p>
      </div>
      <span class="slash-menu__hint">↑↓ 选择 · Enter 确认</span>
    </div>

    <div v-if="items.length === 0" class="slash-menu__empty">
      <p>没有匹配的命令</p>
      <span>换一个关键词，或按 Esc 关闭菜单</span>
    </div>

    <div v-else class="slash-menu__items">
      <button
        v-for="(item, index) in items"
        :key="item.name"
        :ref="(element) => setItemRef(element, index)"
        type="button"
        class="slash-menu__item"
        :class="{ 'is-selected': index === selectedIndex }"
        role="option"
        :aria-selected="index === selectedIndex"
        @mouseenter="selectedIndex = index"
        @click="selectItem(index)"
      >
        <span class="slash-menu__icon" aria-hidden="true">
          <component :is="getIcon(item.name)" />
        </span>
        <span class="slash-menu__copy">
          <span class="slash-menu__item-title">{{ item.title }}</span>
          <span class="slash-menu__description">{{ getDescription(item.name) }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Bot, FileCode, FilePlus, Heading1, Heading2, Heading3, List, ListOrdered, Minus, Quote, Table } from 'lucide-vue-next'
import { nextTick, ref, watch, type Component, type ComponentPublicInstance } from 'vue'
import type { SlashCommand } from './extensions/groups'

const props = defineProps<{
  items: SlashCommand[]
  command: (item: SlashCommand) => void
}>()

const selectedIndex = ref(0)
const menuRef = ref<HTMLElement | null>(null)
const itemRefs = ref<Array<HTMLButtonElement | null>>([])

const descriptions: Record<string, string> = {
  aiWriter: '让 AI 从当前位置继续写作',
  heading1: '用于页面主章节',
  heading2: '用于章节下的主题',
  heading3: '用于更细的内容层级',
  bulletList: '创建无序要点列表',
  orderedList: '创建带顺序的步骤',
  taskList: '创建可勾选的任务',
  insertTable: '插入 3 × 3 数据表格',
  blockquote: '突出引用或重要结论',
  codeBlock: '插入带高亮的代码块',
  horizontalRule: '分隔两个内容主题',
  createSubdocument: '创建并链接一篇子笔记',
}

watch(() => props.items, () => {
  selectedIndex.value = 0
  itemRefs.value = []
}, { deep: false })

function setItemRef(element: Element | ComponentPublicInstance | null, index: number): void {
  itemRefs.value[index] = element instanceof HTMLButtonElement ? element : null
}

function selectItem(index: number): void {
  const item = props.items[index]
  if (item) props.command(item)
}

function moveSelection(delta: number): void {
  const count = props.items.length
  if (count === 0) return
  selectedIndex.value = (selectedIndex.value + delta + count) % count
  void nextTick(() => {
    itemRefs.value[selectedIndex.value]?.scrollIntoView({ block: 'nearest' })
  })
}

function onKeyDown(event: KeyboardEvent): boolean {
  if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    event.preventDefault()
    moveSelection(-1)
    return true
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    event.preventDefault()
    moveSelection(1)
    return true
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    selectItem(selectedIndex.value)
    return true
  }
  return false
}

function onSuggestionKeyDown({ event }: { event: KeyboardEvent }): boolean {
  return onKeyDown(event)
}

function getDescription(name: string): string {
  return descriptions[name] ?? '插入到当前光标位置'
}

function getIcon(name: string): Component | null {
  switch (name) {
    case 'heading1': return Heading1
    case 'heading2': return Heading2
    case 'heading3': return Heading3
    case 'bulletList': return List
    case 'orderedList': return ListOrdered
    case 'codeBlock': return FileCode
    case 'blockquote': return Quote
    case 'aiWriter': return Bot
    case 'taskList': return List
    case 'insertTable': return Table
    case 'horizontalRule': return Minus
    case 'createSubdocument': return FilePlus
    default: return null
  }
}

defineExpose({ onSuggestionKeyDown })
</script>

<style scoped>
.slash-menu {
  width: min(340px, calc(100vw - 24px));
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  outline: none;
  background: var(--background);
  box-shadow: var(--shadow-hero);
  color: var(--foreground);
  font-family: var(--font-sans);
}

.slash-menu__header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 13px 9px;
  border-bottom: 1px solid var(--border);
}

.slash-menu__eyebrow,
.slash-menu__title {
  margin: 0;
}

.slash-menu__eyebrow {
  margin-bottom: 2px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 750;
  letter-spacing: 0.12em;
}

.slash-menu__title {
  font-size: var(--app-text-sm);
  font-weight: 680;
}

.slash-menu__hint {
  padding-bottom: 1px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  white-space: nowrap;
}

.slash-menu__items {
  max-height: 350px;
  padding: 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.slash-menu__item {
  display: flex;
  width: 100%;
  min-height: 49px;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  text-align: left;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard);
}

.slash-menu__item:hover,
.slash-menu__item.is-selected {
  background: var(--foreground-5);
}

.slash-menu__item:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}

.slash-menu__icon {
  display: grid;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  color: var(--foreground-muted);
  font-size: var(--app-text-base);
}

.is-selected .slash-menu__icon {
  background: var(--foreground);
  color: var(--background);
}

.slash-menu__copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}

.slash-menu__item-title {
  font-size: var(--app-text-sm);
  font-weight: 630;
  line-height: 1.35;
}

.slash-menu__description {
  overflow: hidden;
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slash-menu__empty {
  padding: 28px 20px;
  text-align: center;
}

.slash-menu__empty p {
  margin: 0 0 5px;
  font-size: var(--app-text-sm);
  font-weight: 650;
}

.slash-menu__empty span {
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
}

@media (prefers-reduced-motion: reduce) {
  .slash-menu__item {
    transition: none;
  }
}
</style>
