<template>
  <label class="ui-checkbox" :class="{ 'ui-checkbox--boxed': boxed, 'ui-checkbox--disabled': disabled }">
    <input
      ref="inputRef"
      class="ui-checkbox__input"
      type="checkbox"
      :checked="modelValue"
      :disabled="disabled"
      :aria-label="$slots.default ? undefined : label"
      @click.stop
      @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
    >
    <span v-if="$slots.default" class="ui-checkbox__label"><slot /></span>
  </label>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

/**
 * 复选框。
 *
 * 用原生 input 而不是自绘方块：`accent-color` 已经能把配色接到设计 token 上，
 * 原生控件自带键盘、读屏和 indeterminate 三态，自绘要把这些全补一遍。
 *
 * indeterminate 只能用 DOM 属性设置，HTML 里没有对应的 attribute，因此单开一个 watch。
 */
const props = withDefaults(defineProps<{
  modelValue: boolean
  /** 半选态。用于「部分选中」的全选框。 */
  indeterminate?: boolean
  disabled?: boolean
  /** 没有默认插槽时作为无障碍名称。 */
  label?: string
  /** 带底色的容器形态，用于工具栏里与搜索框同高的场合。 */
  boxed?: boolean
}>(), {
  indeterminate: false,
  disabled: false,
  label: undefined,
  boxed: false,
})

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const inputRef = ref<HTMLInputElement | null>(null)

function syncIndeterminate(): void {
  if (inputRef.value) inputRef.value.indeterminate = props.indeterminate
}

onMounted(syncIndeterminate)
watch(() => props.indeterminate, syncIndeterminate)
// 勾选状态变化会让浏览器清掉 indeterminate，重选后要补回来。
watch(() => props.modelValue, syncIndeterminate)
</script>

<style scoped>
.ui-checkbox {
  display: inline-flex;
  align-items: center;
  color: var(--foreground);
  font-size: var(--app-text-xs);
  cursor: pointer;
  gap: 0.5rem;
}

.ui-checkbox--boxed {
  height: var(--component-height-sm);
  padding: 0 0.55rem;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  box-shadow: var(--shadow-flat);
}

.ui-checkbox--disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.ui-checkbox__input {
  width: 0.95rem;
  height: 0.95rem;
  flex-shrink: 0;
  margin: 0;
  accent-color: var(--foreground);
}

.ui-checkbox__input:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.ui-checkbox__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
