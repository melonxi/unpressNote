<template>
  <div v-if="show" class="table-context-menu" :style="{ top: `${y}px`, left: `${x}px` }">
    <button @click="insertTable">插入表格</button>
    <button @click="addColumnAfter">添加列</button>
    <button @click="addRowAfter">添加行</button>
    <button @click="deleteColumn">删除列</button>
    <button @click="deleteRow">删除行</button>
    <button @click="deleteTable">删除表格</button>
    <button @click="mergeCells">合并单元格</button>
    <button @click="splitCell">拆分单元格</button>
    <button @click="toggleHeaderRow">切换表头行</button>
    <button @click="toggleHeaderColumn">切换表头列</button>
  </div>
</template>

<script setup>
import { defineProps, defineEmits } from 'vue';

const props = defineProps({
  editor: {
    type: Object,
    required: false,
    default: null,
  },
  show: Boolean,
  x: Number,
  y: Number,
});

const emit = defineEmits(['close']);

const insertTable = () => {
  if (props.editor) {
    props.editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    emit('close');
  }
};

const addColumnAfter = () => {
  if (props.editor) {
    props.editor.chain().focus().addColumnAfter().run();
    emit('close');
  }
};

const addRowAfter = () => {
  if (props.editor) {
    props.editor.chain().focus().addRowAfter().run();
    emit('close');
  }
};

const deleteColumn = () => {
  if (props.editor) {
    props.editor.chain().focus().deleteColumn().run();
    emit('close');
  }
};

const deleteRow = () => {
  if (props.editor) {
    props.editor.chain().focus().deleteRow().run();
    emit('close');
  }
};

const deleteTable = () => {
  if (props.editor) {
    props.editor.chain().focus().deleteTable().run();
    emit('close');
  }
};

const mergeCells = () => {
  if (props.editor) {
    props.editor.chain().focus().mergeCells().run();
    emit('close');
  }
};

const splitCell = () => {
  if (props.editor) {
    props.editor.chain().focus().splitCell().run();
    emit('close');
  }
};

const toggleHeaderRow = () => {
  if (props.editor) {
    props.editor.chain().focus().toggleHeaderRow().run();
    emit('close');
  }
};

const toggleHeaderColumn = () => {
  if (props.editor) {
    props.editor.chain().focus().toggleHeaderColumn().run();
    emit('close');
  }
};
</script>

<style scoped>
.table-context-menu {
  position: fixed;
  background: white;
  border: 1px solid #ccc;
  box-shadow: 2px 2px 10px rgba(0,0,0,0.1);
  padding: 5px;
  z-index: 1000;
}

.table-context-menu button {
  display: block;
  width: 100%;
  padding: 5px 10px;
  text-align: left;
  background: none;
  border: none;
  cursor: pointer;
}

.table-context-menu button:hover {
  background-color: #f0f0f0;
}
</style>
