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
  background: #ffffff;
  border-radius: 4px;
  box-shadow: rgba(15, 15, 15, 0.05) 0px 0px 0px 1px, 
              rgba(15, 15, 15, 0.1) 0px 3px 6px, 
              rgba(15, 15, 15, 0.2) 0px 9px 24px;
  padding: 6px 0;
  z-index: 1000;
  min-width: 200px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
}

.table-context-menu button {
  display: block;
  width: 100%;
  padding: 6px 14px;
  text-align: left;
  background: none;
  border: none;
  cursor: pointer;
  font-size: 14px;
  color: #37352f;
  transition: background-color 0.1s ease;
  line-height: 1.5;
}

.table-context-menu button:hover {
  background-color: rgba(55, 53, 47, 0.08);
}

.table-context-menu button:active {
  background-color: rgba(55, 53, 47, 0.16);
}

.table-context-menu button:not(:last-child) {
  margin-bottom: 2px;
}
</style>
