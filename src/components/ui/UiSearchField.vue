<template>
  <label class="ui-search-field">
    <Search class="ui-search-field__icon" aria-hidden="true" />
    <input
      ref="inputRef"
      class="ui-search-field__input"
      type="search"
      :value="modelValue"
      :placeholder="placeholder"
      :aria-label="ariaLabel ?? placeholder"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      @keydown.escape.prevent="clear"
    >
    <slot v-if="!modelValue" name="trailing" />
    <button
      v-else
      class="ui-search-field__clear"
      type="button"
      aria-label="清除搜索"
      @click.prevent="clear"
    >
      <X />
    </button>
  </label>
</template>

<script setup lang="ts">
import { Search, X } from 'lucide-vue-next'
import { ref } from 'vue'
/**
 * 侧栏搜索框。
 *
 * 形态来自笔记列表已验收的那一版（图标 + 原生 search input + 尾部插槽），
 * 抽出来是因为垃圾箱、收藏夹、标签管理需要一模一样的东西 ——
 * 不抽就会出现四份逐渐漂移的拷贝。
 *
 * 原生 `type="search"` 自带的清除按钮被隐掉了：它的样式无法接入设计 token，
 * 且在深色主题下是黑色的。改由 trailing 位置自绘，同时兼作 Esc 清空的可见入口。
 */
const props = withDefaults(defineProps<{
  modelValue: string
  placeholder?: string
  ariaLabel?: string
}>(), {
  placeholder: '搜索',
  ariaLabel: undefined,
})

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const inputRef = ref<HTMLInputElement | null>(null)

function clear(): void {
  if (!props.modelValue) return
  emit('update:modelValue', '')
  inputRef.value?.focus()
}

defineExpose({ focus: () => inputRef.value?.focus() })
</script>

<style scoped>
.ui-search-field {
  display: flex;
  min-width: 0;
  height: var(--component-height-sm);
  flex: 1;
  align-items: center;
  padding: 0 0.55rem;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  color: var(--foreground-subtle);
  box-shadow: var(--shadow-flat);
  gap: 0.4rem;
}

.ui-search-field:focus-within {
  color: var(--foreground);
  box-shadow: 0 0 0 2px var(--ring);
}

.ui-search-field__input {
  min-width: 0;
  flex: 1;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--foreground);
  font: inherit;
  font-size: var(--app-text-xs);
}

.ui-search-field__input::placeholder {
  color: var(--foreground-subtle);
}

.ui-search-field__input::-webkit-search-cancel-button {
  display: none;
}

.ui-search-field__clear {
  display: grid;
  width: 1.1rem;
  height: 1.1rem;
  padding: 0;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-subtle);
  cursor: pointer;
  place-items: center;
  transition: color var(--duration-fast) var(--ease-standard),
    background-color var(--duration-fast) var(--ease-standard);
}

.ui-search-field__clear:hover {
  background: var(--foreground-10);
  color: var(--foreground);
}

.ui-search-field__clear:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.ui-search-field__icon {
  flex-shrink: 0;
}

/* 尾部插槽里最常见的是 ⌘K 之类的快捷键提示。 */
.ui-search-field :slotted(kbd) {
  color: var(--foreground-subtle);
  font-family: var(--font-sans);
  font-size: var(--app-text-2xs);
}

@media (prefers-reduced-motion: reduce) {
  .ui-search-field__clear {
    transition: none;
  }
}
</style>
