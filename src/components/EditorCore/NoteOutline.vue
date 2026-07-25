<template>
  <div class="note-outline" v-show="isVisible">
    <div class="outline-header">
      <h3><list-two theme="outline" /></h3>
      <el-button class="close-button" @click="$emit('close')">
        <close theme="outline" />
      </el-button>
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

<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import type { Editor } from '@tiptap/core'
import { Close, ListTwo } from '@icon-park/vue-next'

interface OutlineItem {
  level: number
  text: string
  pos: number
}

const props = defineProps<{
  editor: Editor | null
  isVisible?: boolean
}>()

defineEmits<{ close: [] }>()

const outline = ref<OutlineItem[]>([])

const isEditorReady = computed(() => {
  // v3：editor 卸载时先被 destroy，此时实例非 null 但 state/view 已失效。
  // 守卫必须同时排除已销毁实例，否则切换文章时 watch 回调会访问 null.state 崩溃。
  return props.editor != null && !props.editor.isDestroyed
})

const updateOutline = (): void => {
  if (!isEditorReady.value || !props.editor) return

  const editor = props.editor
  const items: OutlineItem[] = []

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = node.attrs.level
      
      if (typeof level !== 'number' || isNaN(level)) {
        console.warn('标题级别无效:', {
          originalNode: node,
          level: level
        })
        return;
      }
      
      items.push({
        level: level,
        text: node.textContent,
        pos
      })
    }
  })

  outline.value = items
}

const scrollToHeading = (pos: number): void => {
  if (!isEditorReady.value || !props.editor) return

  const editor = props.editor
  editor.chain()
    .focus()
    .setTextSelection(pos)
    .scrollIntoView()
    .run()
}

watch(() => props.editor?.state?.doc, () => {
  if (isEditorReady.value) {
    updateOutline();
  }
}, { immediate: true })

watch(() => props.editor, (newEditor) => {
  if (newEditor) {
    updateOutline();
  }
}, { immediate: true })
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
  margin-right: 16px;
  position: absolute;
  right: 0;
  top: 280px;
  width: 250px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  background-color: var(--background-color-page);
  border: 1px solid var(--el-border-color-lighter);
  box-shadow: 0 2px 12px color-mix(in oklch, var(--foreground) 10%, transparent);
  z-index: 1002;
  border-radius: 8px;
  backdrop-filter: blur(50px);
  background-color: rgba(var(--background-color-page), 0.95);
}

.outline-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.outline-header h3 {
  margin: 0;
  font-size: 14px;
  color: var(--el-text-color-primary);
  display: flex;
  align-items: center;
  padding: 8px;
}

.outline-header h3 svg {
  width: 20px;
  height: 20px;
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

.close-button {
  padding: 8px;
  border: none;
  background: transparent;
  flex-shrink: 0;
  
  svg {
    width: 20px;
    height: 20px;
  }
}
</style>
