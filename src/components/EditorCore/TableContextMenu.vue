<template>
  <div v-if="show" class="table-context-menu" :style="menuPosition">
    <div class="menu-column">
      <div class="menu-group">
        <div class="group-title">插入</div>
        <button @click="insertTable">插入表格</button>
        <button @click="addColumnAfter">添加列</button>
        <button @click="addRowAfter">添加行</button>
      </div>
      <div class="separator"></div>
      <div class="menu-group">
        <div class="group-title">单元格</div>
        <button @click="mergeCells">合并单元格</button>
        <button @click="splitCell">拆分单元格</button>
      </div>
    </div>
    <div class="menu-column">
      <div class="menu-group">
        <div class="group-title">删除</div>
        <button @click="deleteColumn">删除列</button>
        <button @click="deleteRow">删除行</button>
        <button @click="deleteTable">删除表格</button>
      </div>
      <div class="separator"></div>
      <div class="menu-group">
        <div class="group-title">表头</div>
        <button @click="toggleHeaderRow">切换表头行</button>
        <button @click="toggleHeaderColumn">切换表头列</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'
import type { Editor } from '@tiptap/core'

const props = defineProps<{
  editor?: Editor | null
  show?: boolean
  x?: number
  y?: number
}>()

const emit = defineEmits<{ close: [] }>()

const insertTable = (): void => {
  if (props.editor) {
    props.editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    emit('close')
  }
};

const addColumnAfter = (): void => {
  if (props.editor) {
    props.editor.chain().focus().addColumnAfter().run();
    emit('close');
  }
};

const addRowAfter = (): void => {
  if (props.editor) {
    props.editor.chain().focus().addRowAfter().run();
    emit('close');
  }
};

const deleteColumn = (): void => {
  if (props.editor) {
    props.editor.chain().focus().deleteColumn().run();
    emit('close');
  }
};

const deleteRow = (): void => {
  if (props.editor) {
    props.editor.chain().focus().deleteRow().run();
    emit('close');
  }
};

const deleteTable = (): void => {
  if (props.editor) {
    props.editor.chain().focus().deleteTable().run();
    emit('close');
  }
};

const mergeCells = (): void => {
  if (props.editor) {
    props.editor.chain().focus().mergeCells().run();
    emit('close');
  }
};

const splitCell = (): void => {
  if (props.editor) {
    props.editor.chain().focus().splitCell().run();
    emit('close');
  }
};

const toggleHeaderRow = (): void => {
  if (props.editor) {
    props.editor.chain().focus().toggleHeaderRow().run();
    emit('close');
  }
};

const toggleHeaderColumn = (): void => {
  if (props.editor) {
    props.editor.chain().focus().toggleHeaderColumn().run();
    emit('close');
  }
};

// Add computed property for menu positioning
const menuPosition = computed<CSSProperties>(() => {
  if (!props.show) return {};
  
  // Get editor container element
  const editorContainer = document.querySelector('.editor-core');
  if (!editorContainer) return {};
  
  // Get editor container boundaries
  const editorRect = editorContainer.getBoundingClientRect();
  
  // Get menu dimensions
  const menuWidth = 240; // min-width from CSS
  const menuHeight = 300; // approximate max height
  
  // Calculate initial position relative to editor container
  let left = (props.x ?? 0) - editorRect.left
  let top = (props.y ?? 0) - editorRect.top
  
  // Adjust position if menu would overflow editor container
  if (left + menuWidth > editorRect.width) {
    left = editorRect.width - menuWidth - 10;
  }
  
  if (top + menuHeight > editorRect.height) {
    top = editorRect.height - menuHeight - 10;
  }
  
  // Ensure menu doesn't go off-screen to the left or top
  left = Math.max(10, left);
  top = Math.max(10, top);
  
  return {
    left: `${left}px`,
    top: `${top}px`,
    position: 'absolute' // Change from fixed to absolute
  };
});
</script>

<style lang="scss" scoped>
.table-context-menu {
  position: absolute;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background-color: var(--background);
  box-shadow: var(--shadow-hero);
  z-index: var(--z-dropdown);
  min-width: 240px;
  font-family: var(--font-sans);
  max-height: calc(100% - 20px);
  overflow-y: auto;
  display: flex;
  gap: 6px;
}

.menu-column {
  flex: 1;
  min-width: 80px;
}

.menu-group {
  margin-bottom: 0;
}

.menu-group:last-child {
  margin-bottom: 0;
}

.group-title {
  font-size: var(--app-text-2xs);
  font-weight: 720;
  color: var(--foreground-subtle);
  padding: 5px 7px 4px;
  margin-bottom: 1px;
  letter-spacing: 0.08em;
}

.table-context-menu button {
  display: block;
  width: 100%;
  padding: 7px;
  text-align: left;
  background: none;
  border: none;
  border-radius: var(--radius-component-sm);
  cursor: pointer;
  font-size: var(--app-text-sm);
  color: var(--foreground);
  transition: background-color var(--duration-fast) var(--ease-standard);
  line-height: 1.35;
  margin-bottom: 0;
}

.table-context-menu button:hover {
  background-color: var(--foreground-5);
}

.table-context-menu button:active {
  background-color: var(--foreground-20);
}

.table-context-menu button:not(:last-child) {
  margin-bottom: 1px;
}

.separator {
  width: 100%;
  height: 1px;
  background-color: var(--foreground-10);
  margin: 4px 0;
}

@media (prefers-reduced-motion: reduce) {
  .table-context-menu button {
    transition: none;
  }
}
</style>
