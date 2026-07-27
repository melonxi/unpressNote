<template>
  <span
    v-bind="$attrs"
    class="ui-tag"
    :class="{ 'ui-tag--interactive': interactive, 'ui-tag--selected': selected }"
  >
    <span class="ui-tag__label"><slot /></span>
    <button
      v-if="closable"
      type="button"
      class="ui-tag__close"
      aria-label="移除标签"
      @click.stop="$emit('close')"
    >
      <X />
    </button>
  </span>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next'
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{
  closable?: boolean
  interactive?: boolean
  /** 多选场景下的选中态。用中性高亮，不用语义色 —— 选中不是状态告警。 */
  selected?: boolean
}>(), {
  closable: false,
  interactive: false,
  selected: false,
})

defineEmits<{ close: [] }>()
</script>

<style scoped>
.ui-tag {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-height: 1.6rem;
  padding: 0 0.5rem;
  border-radius: 999rem;
  background: var(--foreground-5);
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  line-height: 1;
  gap: 0.25rem;
}

.ui-tag--interactive {
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard);
}

.ui-tag--interactive:hover {
  background: var(--foreground-10);
  color: var(--foreground);
}

.ui-tag--interactive:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

/* 选中用反相实色而不是描边：标签云里几十个 chip 平铺，
   1px 边框的差异在扫视时几乎看不出来。 */
.ui-tag--selected {
  background: var(--foreground);
  color: var(--background);
}

.ui-tag--selected.ui-tag--interactive:hover {
  background: var(--foreground-90);
  color: var(--background);
}

.ui-tag--selected .ui-tag__close:hover {
  background: oklch(from var(--background) l c h / 0.25);
  color: var(--background);
}

.ui-tag__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-tag__close {
  display: inline-grid;
  width: 1rem;
  height: 1rem;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.ui-tag__close:hover {
  background: var(--foreground-10);
  color: var(--foreground);
}

.ui-tag__close:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}
</style>
