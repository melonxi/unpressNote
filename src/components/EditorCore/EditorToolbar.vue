<template>
  <div v-if="editor" class="editor-toolbar">
    <div class="button-group">
      <el-tooltip content="标题1" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHeading({ level: 1 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 1 }) }">
          <icon-h1 theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="标题2" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHeading({ level: 2 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 2 }) }">
          <icon-h2 theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="标题3" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHeading({ level: 3 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 3 }) }">
          <icon-h3 theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="段落" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setParagraph().run()" :class="{ 'is-active': editor.isActive('paragraph') }">
          <paragraph-alphabet theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="粗体" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleBold().run()" :class="{ 'is-active': editor.isActive('bold') }">
          <text-bold theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="斜体" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleItalic().run()" :class="{ 'is-active': editor.isActive('italic') }">
          <text-italic theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="删除线" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleStrike().run()" :class="{ 'is-active': editor.isActive('strike') }">
          <strikethrough theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="高亮" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleHighlight().run()" :class="{ 'is-active': editor.isActive('highlight') }">
          <high-light theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="左对齐" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('left').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'left' }) }">
          <align-text-left theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="居中" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('center').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'center' }) }">
          <align-text-center theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="右对齐" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('right').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'right' }) }">
          <align-text-right theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="两端对齐" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().setTextAlign('justify').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'justify' }) }">
          <align-text-both theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="插入图片" placement="bottom" :show-after="300">
        <el-button @click="$emit('add-image')">
          <add-picture theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
      <el-tooltip content="任务列表" placement="bottom" :show-after="300">
        <el-button @click="editor.chain().focus().toggleTaskList().run()" :class="{ 'is-active': editor.isActive('taskList') }">
          <list theme="outline" size="24" fill="#333"/>
        </el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { defineProps, defineEmits } from 'vue';
import { ElButton, ElTooltip } from 'element-plus';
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
  AddPicture 
} from '@icon-park/vue-next';
import '@icon-park/vue-next/styles/index.css';

const props = defineProps({
  editor: {
    type: Object,
    required: true,
  },
});

const emit = defineEmits([
  'add-image',
]);
</script>

<style lang="scss" scoped>
.editor-toolbar {
  padding: 0.5rem;
  border-bottom: 1px solid var(--el-border-color-light);

  .button-group {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  :deep(.el-button) {
    padding: 6px;
    border: none;

    &.is-active {
      background-color: var(--el-color-primary-light-9);
      color: var(--el-color-primary);

      :deep(svg) {
        fill: var(--el-color-primary);
      }
    }
  }
}
</style>