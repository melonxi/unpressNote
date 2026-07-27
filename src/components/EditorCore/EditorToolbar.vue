<template>
  <div v-if="editor" class="editor-toolbar" aria-label="编辑器工具栏">
    <div class="editor-toolbar__scroller">
      <div class="toolbar-group" aria-label="文本层级">
        <button
          v-for="heading in headingButtons"
          :key="heading.label"
          type="button"
          class="toolbar-button toolbar-button--text"
          :class="{ 'is-active': heading.isActive() }"
          :title="heading.title"
          :aria-label="heading.title"
          :aria-pressed="heading.isActive()"
          @click="heading.action"
        >
          {{ heading.label }}
        </button>
      </div>

      <span class="toolbar-separator" aria-hidden="true"></span>

      <div class="toolbar-group" aria-label="文字格式">
        <button
          v-for="item in formattingButtons"
          :key="item.title"
          type="button"
          class="toolbar-button"
          :class="{ 'is-active': item.isActive?.() }"
          :title="item.title"
          :aria-label="item.title"
          :aria-pressed="item.isActive ? item.isActive() : undefined"
          @click="item.action"
        >
          <component :is="item.icon" />
        </button>
      </div>

      <span class="toolbar-separator" aria-hidden="true"></span>

      <div class="toolbar-group" aria-label="列表与结构">
        <button
          v-for="item in structureButtons"
          :key="item.title"
          type="button"
          class="toolbar-button"
          :class="{ 'is-active': item.isActive?.() }"
          :title="item.title"
          :aria-label="item.title"
          :aria-pressed="item.isActive ? item.isActive() : undefined"
          @click="item.action"
        >
          <component :is="item.icon" />
        </button>
      </div>

      <span class="toolbar-separator" aria-hidden="true"></span>

      <div class="toolbar-group" aria-label="插入">
        <button
          v-for="item in insertButtons"
          :key="item.title"
          type="button"
          class="toolbar-button"
          :title="item.title"
          :aria-label="item.title"
          @click="item.action"
        >
          <component :is="item.icon" />
        </button>
        <input
          ref="fileInput"
          class="visually-hidden"
          type="file"
          accept="image/*"
          @change="handleFileUpload"
        />
      </div>

      <span class="toolbar-separator" aria-hidden="true"></span>

      <div class="toolbar-group" aria-label="历史与视图">
        <button
          type="button"
          class="toolbar-button"
          title="撤销"
          aria-label="撤销"
          :disabled="!editor.can().chain().focus().undo().run()"
          @click="$emit('undo')"
        >
          <Undo2 />
        </button>
        <button
          type="button"
          class="toolbar-button"
          title="重做"
          aria-label="重做"
          :disabled="!editor.can().chain().focus().redo().run()"
          @click="$emit('redo')"
        >
          <Redo2 />
        </button>
        <button
          type="button"
          class="toolbar-button"
          :class="{ 'is-active': isSearchActive }"
          title="在笔记内搜索"
          aria-label="在笔记内搜索"
          :aria-pressed="isSearchActive"
          @click="$emit('toggle-search')"
        >
          <Search />
        </button>
        <button
          type="button"
          class="toolbar-button"
          :class="{ 'is-active': isOutlineActive }"
          title="显示大纲"
          aria-label="显示大纲"
          :aria-pressed="isOutlineActive"
          @click="$emit('toggle-outline')"
        >
          <List />
        </button>

        <details ref="exportMenu" class="toolbar-menu">
          <summary class="toolbar-button" title="导出笔记" aria-label="导出笔记">
            <Download />
          </summary>
          <div class="toolbar-menu__popover">
            <p class="toolbar-menu__label">导出笔记</p>
            <button
              v-for="format in exportFormats"
              :key="format.value"
              type="button"
              @click="handleExport(format.value)"
            >
              <span>{{ format.label }}</span>
              <span class="toolbar-menu__suffix">{{ format.suffix }}</span>
            </button>
          </div>
        </details>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Bold, Code, Download, Highlighter, ImagePlus, Italic, List, ListOrdered, Minus, Redo2, Search, Strikethrough, Table, Underline, Undo2, Upload } from 'lucide-vue-next'
import { ref, type Component } from 'vue'
import type { Editor } from '@tiptap/core'
const props = defineProps<{
  editor: Editor
  isSearchActive?: boolean
  isOutlineActive?: boolean
}>()

const emit = defineEmits<{
  'add-image': []
  'add-image-from-file': [file: File]
  undo: []
  redo: []
  export: [format: string]
  'toggle-search': []
  'toggle-outline': []
}>()

interface ToolbarItem {
  title: string
  icon: Component
  action: () => void
  isActive?: () => boolean
}

const headingButtons = [
  {
    label: 'H1',
    title: '一级标题',
    action: () => props.editor.chain().focus().toggleHeading({ level: 1 }).run(),
    isActive: () => props.editor.isActive('heading', { level: 1 }),
  },
  {
    label: 'H2',
    title: '二级标题',
    action: () => props.editor.chain().focus().toggleHeading({ level: 2 }).run(),
    isActive: () => props.editor.isActive('heading', { level: 2 }),
  },
  {
    label: 'H3',
    title: '三级标题',
    action: () => props.editor.chain().focus().toggleHeading({ level: 3 }).run(),
    isActive: () => props.editor.isActive('heading', { level: 3 }),
  },
  {
    label: 'P',
    title: '正文',
    action: () => props.editor.chain().focus().setParagraph().run(),
    isActive: () => props.editor.isActive('paragraph'),
  },
]

const formattingButtons: ToolbarItem[] = [
  {
    title: '粗体',
    icon: Bold,
    action: () => props.editor.chain().focus().toggleBold().run(),
    isActive: () => props.editor.isActive('bold'),
  },
  {
    title: '斜体',
    icon: Italic,
    action: () => props.editor.chain().focus().toggleItalic().run(),
    isActive: () => props.editor.isActive('italic'),
  },
  {
    title: '删除线',
    icon: Strikethrough,
    action: () => props.editor.chain().focus().toggleStrike().run(),
    isActive: () => props.editor.isActive('strike'),
  },
  {
    title: '下划线',
    icon: Underline,
    action: () => props.editor.chain().focus().toggleUnderline().run(),
    isActive: () => props.editor.isActive('underline'),
  },
  {
    title: '高亮',
    icon: Highlighter,
    action: () => props.editor.chain().focus().toggleHighlight().run(),
    isActive: () => props.editor.isActive('highlight'),
  },
  {
    title: '行内代码',
    icon: Code,
    action: () => props.editor.chain().focus().toggleCode().run(),
    isActive: () => props.editor.isActive('code'),
  },
]

const structureButtons: ToolbarItem[] = [
  {
    title: '无序列表',
    icon: List,
    action: () => props.editor.chain().focus().toggleBulletList().run(),
    isActive: () => props.editor.isActive('bulletList'),
  },
  {
    title: '有序列表',
    icon: ListOrdered,
    action: () => props.editor.chain().focus().toggleOrderedList().run(),
    isActive: () => props.editor.isActive('orderedList'),
  },
  {
    title: '任务列表',
    icon: List,
    action: () => props.editor.chain().focus().toggleTaskList().run(),
    isActive: () => props.editor.isActive('taskList'),
  },
]

const fileInput = ref<HTMLInputElement | null>(null)

const insertButtons: ToolbarItem[] = [
  {
    title: '从链接插入图片',
    icon: ImagePlus,
    action: () => emit('add-image'),
  },
  {
    title: '上传图片',
    icon: Upload,
    action: () => fileInput.value?.click(),
  },
  {
    title: '插入表格',
    icon: Table,
    action: () => props.editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    title: '插入分隔线',
    icon: Minus,
    action: () => props.editor.chain().focus().setHorizontalRule().run(),
  },
]

const exportFormats = [
  { value: 'markdown', label: 'Markdown', suffix: '.md' },
  { value: 'pdf', label: 'PDF', suffix: '.pdf' },
  { value: 'html', label: 'HTML', suffix: '.html' },
  { value: 'txt', label: '纯文本', suffix: '.txt' },
  { value: 'json', label: '结构化数据', suffix: '.json' },
  { value: 'image', label: '长图', suffix: '.png' },
]

const exportMenu = ref<HTMLDetailsElement | null>(null)

const handleFileUpload = (event: Event): void => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) emit('add-image-from-file', file)
  input.value = ''
}

const handleExport = (format: string): void => {
  emit('export', format)
  if (exportMenu.value) exportMenu.value.open = false
}
</script>

<style scoped>
.editor-toolbar {
  flex: 0 0 auto;
  border-block: 1px solid var(--border);
  background: color-mix(in oklch, var(--background) 96%, transparent);
}

.editor-toolbar__scroller {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  width: min(100%, 824px);
  min-height: 46px;
  margin: 0 auto;
  padding: 6px 32px;
  overflow-x: auto;
  scrollbar-width: none;
}

.editor-toolbar__scroller::-webkit-scrollbar {
  display: none;
}

.toolbar-group {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
}

.toolbar-button {
  display: inline-grid;
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
  font: inherit;
  list-style: none;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard),
    opacity var(--duration-fast) var(--ease-standard);
}

.toolbar-button::-webkit-details-marker {
  display: none;
}

.toolbar-button:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.toolbar-button:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}

.toolbar-button.is-active {
  background: var(--foreground-10);
  color: var(--foreground);
}

.toolbar-button:disabled {
  cursor: default;
  opacity: 0.35;
}

.toolbar-button--text {
  font-size: var(--app-text-xs);
  font-weight: 720;
  letter-spacing: -0.02em;
}

.toolbar-separator {
  flex: 0 0 auto;
  width: 1px;
  height: 18px;
  margin: 0 5px;
  background: var(--foreground-10);
}

.toolbar-menu {
  position: relative;
}

.toolbar-menu[open] > .toolbar-button {
  background: var(--foreground-10);
  color: var(--foreground);
}

.toolbar-menu__popover {
  position: fixed;
  z-index: var(--z-dropdown);
  width: 190px;
  margin-top: 7px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-medium);
}

.toolbar-menu__label {
  margin: 0;
  padding: 6px 8px 5px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.toolbar-menu__popover button {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  padding: 7px 8px;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-sm);
  text-align: left;
}

.toolbar-menu__popover button:hover {
  background: var(--foreground-5);
}

.toolbar-menu__suffix {
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 720px) {
  .editor-toolbar__scroller {
    padding-inline: 20px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .toolbar-button {
    transition: none;
  }
}
</style>
