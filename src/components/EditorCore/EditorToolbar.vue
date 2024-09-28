<template>
  <div v-if="editor" class="editor-toolbar">
    <div class="button-group">
      <button @click="editor.chain().focus().toggleHeading({ level: 1 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 1 }) }">
        H1
      </button>
      <button @click="editor.chain().focus().toggleHeading({ level: 2 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 2 }) }">
        H2
      </button>
      <button @click="editor.chain().focus().toggleHeading({ level: 3 }).run()" :class="{ 'is-active': editor.isActive('heading', { level: 3 }) }">
        H3
      </button>
      <button @click="editor.chain().focus().setParagraph().run()" :class="{ 'is-active': editor.isActive('paragraph') }">
        段落
      </button>
      <button @click="editor.chain().focus().toggleBold().run()" :class="{ 'is-active': editor.isActive('bold') }">
        粗体
      </button>
      <button @click="editor.chain().focus().toggleItalic().run()" :class="{ 'is-active': editor.isActive('italic') }">
        斜体
      </button>
      <button @click="editor.chain().focus().toggleStrike().run()" :class="{ 'is-active': editor.isActive('strike') }">
        删除线
      </button>
      <button @click="editor.chain().focus().toggleHighlight().run()" :class="{ 'is-active': editor.isActive('highlight') }">
        高亮
      </button>
      <button @click="editor.chain().focus().setTextAlign('left').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'left' }) }">
        左对齐
      </button>
      <button @click="editor.chain().focus().setTextAlign('center').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'center' }) }">
        居中
      </button>
      <button @click="editor.chain().focus().setTextAlign('right').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'right' }) }">
        右对齐
      </button>
      <button @click="editor.chain().focus().setTextAlign('justify').run()" :class="{ 'is-active': editor.isActive({ textAlign: 'justify' }) }">
        两端对齐
      </button>
      <button @click="handleInsertTable">
        Insert Table
      </button>
      <button @click="handleAddColumnBefore" :disabled="!editor.can().addColumnBefore()">
        Add Column Before
      </button>
      <button @click="$emit('add-image')">
        插入图片
      </button>
      <button @click="$emit('insert-table')">
        Insert Table
      </button>
      <button @click="$emit('add-column-after')" :disabled="!editor.can().addColumnAfter()">
        Add Column After
      </button>
      <button @click="$emit('delete-column')" :disabled="!editor.can().deleteColumn()">
        Delete Column
      </button>
      <button @click="$emit('add-row-before')" :disabled="!editor.can().addRowBefore()">
        Add Row Before
      </button>
      <button @click="$emit('add-row-after')" :disabled="!editor.can().addRowAfter()">
        Add Row After
      </button>
      <button @click="$emit('delete-row')" :disabled="!editor.can().deleteRow()">
        Delete Row
      </button>
      <button @click="$emit('delete-table')" :disabled="!editor.can().deleteTable()">
        Delete Table
      </button>
      <button @click="$emit('merge-cells')" :disabled="!editor.can().mergeCells()">
        Merge Cells
      </button>
      <button @click="$emit('split-cell')" :disabled="!editor.can().splitCell()">
        Split Cell
      </button>
      <button @click="$emit('toggle-header-column')" :disabled="!editor.can().toggleHeaderColumn()">
        Toggle Header Column
      </button>
      <button @click="$emit('toggle-header-row')" :disabled="!editor.can().toggleHeaderRow()">
        Toggle Header Row
      </button>
      <button @click="$emit('toggle-header-cell')" :disabled="!editor.can().toggleHeaderCell()">
        Toggle Header Cell
      </button>
    </div>
  </div>
</template>

<script setup>
import { defineProps, defineEmits } from 'vue';

const props = defineProps({
  editor: {
    type: Object,
    required: true,
  },
});

const emit = defineEmits([
  'add-image',
  'insert-table',
  'add-column-before',
  'add-column-after',
  'delete-column',
  'add-row-before',
  'add-row-after',
  'delete-row',
  'delete-table',
  'merge-cells',
  'split-cell',
  'toggle-header-column',
  'toggle-header-row',
  'toggle-header-cell'
]);

const handleInsertTable = () => {
  console.log('EditorToolbar: Insert Table button clicked');
  emit('insert-table');
};

const handleAddColumnBefore = () => {
  console.log('EditorToolbar: Add Column Before button clicked');
  emit('add-column-before');
};
</script>

<style lang="scss" scoped>
.editor-toolbar {
  padding: 0.5rem;
  border-bottom: 1px solid #ccc;

  .button-group {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  button {
    border: none;
    background: none;
    font-size: 0.85rem;
    cursor: pointer;
    padding: 0.25rem 0.5rem;
    border-radius: 0.25rem;

    &:hover {
      background-color: #f0f0f0;
    }

    &.is-active {
      background-color: #e0e0e0;
    }
  }
}
</style>