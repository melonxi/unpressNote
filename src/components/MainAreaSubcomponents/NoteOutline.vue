<template>
  <div class="note-outline" v-if="isEditorReady">
    <div class="outline-header">
      <h3>大纲</h3>
    </div>
    <div class="outline-content">
      <template v-if="outline.length > 0">
        <div 
          v-for="(item, index) in outline" 
          :key="index"
          class="outline-item"
          :style="{ paddingLeft: `${item.level * 12}px` }"
          @click="scrollToHeading(item.pos)"
        >
          <span class="heading-level" :title="`Debug: level=${item.level}, type=${typeof item.level}`">
            H{{ item.level }}
          </span>
          <el-tooltip
            :content="item.text"
            placement="left"
            :hide-after="0"
            :show-after="100"
            :show-arrow="false"
            popper-class="outline-tooltip"
          >
            <span class="heading-text">{{ item.text }}</span>
          </el-tooltip>
        </div>
      </template>
      <div v-else class="empty-outline">
        没有找到标题
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, computed } from 'vue';

// Props definition
const props = defineProps({
  editor: {
    type: Object,
    required: true,
    validator: (value) => {
      return value && value.editor != null;
    }
  }
});

// Reactive references
const outline = ref([]);

// Computed properties
const isEditorReady = computed(() => {
  return props.editor?.editor != null;
});

// Methods
const updateOutline = () => {
  if (!isEditorReady.value) return;
  
  const editor = props.editor.editor;
  const items = [];
  
  console.log('开始更新大纲');
  
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = node.attrs.level;
      
      console.log('找到标题节点:', {
        nodeName: node.type.name,
        nodeAttrs: node.attrs,
        level: level,
        text: node.textContent,
        pos: pos
      });
      
      if (typeof level !== 'number' || isNaN(level)) {
        console.warn('标题级别无效:', {
          originalNode: node,
          level: level
        });
        return;
      }
      
      items.push({
        level: level,
        text: node.textContent,
        pos
      });
    }
  });
  
  console.log('更新后的大纲项:', items);
  
  outline.value = items;
};

const scrollToHeading = (pos) => {
  if (!isEditorReady.value) return;
  
  const editor = props.editor.editor;
  editor.chain()
    .focus()
    .setTextSelection(pos)
    .scrollIntoView()
    .run();
};

// Watchers - Define after all methods are declared
watch(() => props.editor?.editor?.state?.doc, () => {
  if (isEditorReady.value) {
    updateOutline();
  }
}, { immediate: true });

// Optional: Add watcher for editor instance changes
watch(() => props.editor?.editor, (newEditor) => {
  if (newEditor) {
    updateOutline();
  }
}, { immediate: true });
</script>

<style>
/* 注意：这里不使用 scoped，因为需要影响 tooltip 组件 */
.outline-tooltip {
  max-width: 300px !important;
}

.outline-tooltip .el-tooltip__content {
  word-break: break-all;
  white-space: normal;
  line-height: 1.5;
}
</style>

<style scoped>
.note-outline {
  position: absolute;
  right: 0;
  top: 80px;
  width: 250px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  background-color: var(--background-color-page);
  border-left: 1px solid var(--el-border-color-lighter);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
  z-index: 1000;
  border-radius: 8px;
  backdrop-filter: blur(50px);
  background-color: rgba(var(--background-color-page), 0.95);
}

.outline-header {
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.outline-header h3 {
  margin: 0;
  font-size: 14px;
  color: var(--el-text-color-primary);
}

.outline-content {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
  max-height: calc(80vh - 45px);
}

.outline-item {
  padding: 6px 16px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  transition: all 0.3s;
  display: flex;
  align-items: center;
  gap: 8px;
}

.heading-level {
  font-size: 11px;
  padding: 2px 4px;
  background-color: var(--el-fill-color);
  border-radius: 4px;
  color: var(--el-text-color-secondary);
  flex-shrink: 0;
}

.outline-item:hover {
  background-color: var(--el-fill-color-light);
  color: var(--el-color-primary);
  
  .heading-level {
    background-color: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
  }
}

.empty-outline {
  padding: 16px;
  text-align: center;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.heading-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}
</style> 