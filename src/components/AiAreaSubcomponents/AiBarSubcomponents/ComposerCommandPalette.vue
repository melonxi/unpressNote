<template>
  <div v-if="visible" class="command-palette" role="listbox" :aria-label="title">
    <div class="palette-title">{{ title }}</div>
    <div v-if="!items.length" class="palette-empty">{{ emptyText }}</div>
    <button
      v-for="(item, index) in items"
      :key="item.key"
      class="palette-item"
      :class="{ 'is-active': index === activeIndex }"
      type="button"
      role="option"
      :aria-selected="index === activeIndex"
      @mouseenter="emit('hover', index)"
      @mousedown.prevent="emit('select', index)"
    >
      <span class="palette-item__label">{{ item.label }}</span>
      <span v-if="item.description" class="palette-item__description">{{ item.description }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import type { PaletteItem } from './composerCommands'

defineProps<{
  visible: boolean
  title: string
  items: PaletteItem[]
  activeIndex: number
  emptyText: string
}>()

const emit = defineEmits<{
  (event: 'select', index: number): void
  (event: 'hover', index: number): void
}>()
</script>

<style scoped>
/* 浮在输入框上方，不挤压布局 —— 输入框本身会随内容长高，
   面板若参与文档流，每次筛选都会把输入框顶得跳一下。 */
.command-palette {
  position: absolute;
  bottom: calc(100% + 0.4rem);
  left: 0;
  right: 0;
  z-index: var(--z-dropdown);
  max-height: 16rem;
  overflow-y: auto;
  padding: 0.3rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-middle);
}

.palette-title {
  padding: 0.25rem 0.5rem 0.35rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 700;
  letter-spacing: 0.08em;
}

.palette-empty {
  padding: 0.5rem;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
}

.palette-item {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.1rem;
  padding: 0.35rem 0.5rem;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground);
  text-align: left;
  cursor: pointer;
}

.palette-item.is-active {
  background: var(--foreground-5);
}

.palette-item__label {
  font-size: var(--app-text-sm);
  font-weight: 600;
}

.palette-item__description {
  overflow: hidden;
  width: 100%;
  color: var(--foreground-muted);
  font-size: var(--app-text-2xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
