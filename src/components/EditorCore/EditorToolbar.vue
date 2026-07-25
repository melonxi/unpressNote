<template>
  <div v-if="editor" class="editor-toolbar">
    <div class="button-group">
      <el-tooltip content="标题1" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHeading({ level: 1 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 1 }) }">
          <icon-h1 theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="标题2" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHeading({ level: 2 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 2 }) }">
          <icon-h2 theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="标题3" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHeading({ level: 3 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 3 }) }">
          <icon-h3 theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="段落" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setParagraph().run()" :class="{ 'is-active': editor.isActive('paragraph') }">
          <paragraph-alphabet theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="粗体" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleBold().run()" :class="{ 'is-active': editor.isActive('bold') }">
          <text-bold theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="斜体" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleItalic().run()" :class="{ 'is-active': editor.isActive('italic') }">
          <text-italic theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="删除线" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleStrike().run()" :class="{ 'is-active': editor.isActive('strike') }">
          <strikethrough theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="下划线" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleUnderline().run()" :class="{ 'is-active': editor.isActive('underline') }">
          <text-underline theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="高亮" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHighlight().run()" :class="{ 'is-active': editor.isActive('highlight') }">
          <high-light theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="内联代码" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleCode().run()" :class="{ 'is-active': editor.isActive('code') }">
          <code-icon theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="左对齐" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('left').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'left' }) }">
          <align-text-left theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="居中" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('center').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'center' }) }">
          <align-text-center theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="右对齐" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('right').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'right' }) }">
          <align-text-right theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="两端对齐" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('justify').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'justify' }) }">
          <align-text-both theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="插入图片" placement="bottom" :show-after="300">
        <el-button @click="$emit('add-image')">
          <add-picture theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="上传图片" placement="bottom" :show-after="300">
        <el-button @click="triggerFileUpload">
          <upload-picture theme="outline" />
        </el-button>
      </el-tooltip>
      <input
        type="file"
        ref="fileInput"
        style="display: none"
        @change="handleFileUpload"
        accept="image/*"
      />
      <el-tooltip content="水平线" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setHorizontalRule().run()">
          <dividing-line-one theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="插入表格" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()">
          <insert-table theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="任务列表" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleTaskList().run()" :class="{ 'is-active': editor.isActive('taskList') }">
          <list theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="无序列表" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleBulletList().run()" :class="{ 'is-active': editor.isActive('bulletList') }">
          <unordered-list theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="有序列表" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleOrderedList().run()" :class="{ 'is-active': editor.isActive('orderedList') }">
          <ordered-list theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="撤销" placement="bottom" :show-after="300">
        <el-button @click="$emit('undo')">
          <undo theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="重做" placement="bottom" :show-after="300">
        <el-button @click="$emit('redo')">
          <redo theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="搜索" placement="bottom" :show-after="300">
        <el-button @click="$emit('toggle-search')" :class="{ 'is-active': isSearchActive }">
          <search theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="大纲" placement="bottom" :show-after="300">
        <el-button @click="$emit('toggle-outline')" :class="{ 'is-active': isOutlineActive }">
          <list-two theme="outline" />
        </el-button>
      </el-tooltip>
      <el-dropdown @command="handleExport">
        <el-button>
          <export theme="outline" />
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="json">导出为 JSON</el-dropdown-item>
            <el-dropdown-item command="html">导出为 HTML</el-dropdown-item>
            <el-dropdown-item command="txt">导出为 TXT</el-dropdown-item>
            <el-dropdown-item command="pdf">导出为 PDF</el-dropdown-item>
            <el-dropdown-item command="markdown">导出为 Markdown</el-dropdown-item>
            <el-dropdown-item command="image">导出为图片</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
  </div>
</template>

<script setup lang="ts">
import { defineProps, defineEmits, ref, inject } from 'vue';
import type { Editor } from '@tiptap/core'
import { ElButton, ElTooltip, ElDropdown, ElDropdownItem, ElDropdownMenu } from 'element-plus';
import { 
  AlignTextLeft, 
  AlignTextCenter, 
  AlignTextRight, 
  H1 as IconH1, 
  H2 as IconH2, 
  H3 as IconH3, 
  ParagraphAlphabet, 
  TextBold, 
  TextItalic, 
  HighLight, 
  AlignTextBoth, 
  Strikethrough, 
  List, 
  AddPicture, 
  UploadPicture,
  DividingLineOne,
  InsertTable,
  TextUnderline,
  Code as CodeIcon,
  UnorderedList,
  OrderedList,
  Undo,
  Redo,
  Export,
  Search,
  ListTwo
} from '@icon-park/vue-next';
import '@icon-park/vue-next/styles/index.css';

defineProps<{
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

const fileInput = ref<HTMLInputElement | null>(null)

const triggerFileUpload = (): void => {
  fileInput.value?.click()
}

const handleFileUpload = (event: Event): void => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    emit('add-image-from-file', file)
  }
  // Reset file input
  input.value = ''
}

const handleExport = (command: string): void => {
  emit('export', command)
}

</script>

<style lang="scss" scoped>
.editor-toolbar {
  --icon-size: 20px;
  --icon-color: var(--foreground);
  --button-padding: 8px;
  --button-gap: 4px;

  padding: 8px 16px;

  .button-group {
    display: flex;
    flex-wrap: wrap;
    gap: var(--button-gap);
  }

  :deep(.el-button) {
    padding: var(--button-padding);
    border: none;
    background-color: transparent;
    border-radius: 4px;
    margin: 0 8px; // 新增：设置左右边距为8px

    svg {
      width: var(--icon-size);
      height: var(--icon-size);
      fill: transparent;
      stroke: var(--icon-color);
    }

    &.is-active {
      background-color: var(--el-color-primary-light-9);
      color: var(--el-color-primary);

      svg {
        stroke: var(--el-color-primary);
      }
    }

    &:hover {
      background-color: var(--el-color-primary-light-9);
    }
  }
}
</style>
