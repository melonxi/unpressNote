<template>
  <UiDialog
    :model-value="request !== null"
    :title="request?.options.title ?? ''"
    @update:model-value="handleToggle"
  >
    <div class="ui-prompt">
      <p v-if="request?.options.message" class="ui-prompt__message">{{ request.options.message }}</p>
      <p v-if="request?.options.detail" class="ui-prompt__detail">{{ request.options.detail }}</p>

      <label v-if="promptOptions" class="ui-prompt__field">
        <span v-if="promptOptions.label" class="ui-prompt__label">{{ promptOptions.label }}</span>
        <textarea
          v-if="promptOptions.multiline"
          ref="controlRef"
          v-model="value"
          class="ui-prompt__control ui-prompt__control--multiline"
          data-autofocus
          rows="4"
          :placeholder="promptOptions.placeholder"
          :aria-invalid="error !== '' || undefined"
          :aria-describedby="error ? errorId : undefined"
        />
        <input
          v-else
          ref="controlRef"
          v-model="value"
          class="ui-prompt__control"
          data-autofocus
          type="text"
          :placeholder="promptOptions.placeholder"
          :aria-invalid="error !== '' || undefined"
          :aria-describedby="error ? errorId : undefined"
          @keydown.enter.prevent="accept"
        >
        <span v-if="error" :id="errorId" class="ui-prompt__error" role="alert">{{ error }}</span>
      </label>
    </div>

    <template #footer>
      <UiButton variant="ghost" @click="cancel">{{ cancelText }}</UiButton>
      <UiButton :variant="request?.options.tone === 'danger' ? 'danger' : 'primary'" @click="accept">
        {{ confirmText }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import UiButton from './UiButton.vue'
import UiDialog from './UiDialog.vue'
import {
  type PromptOptions,
  acceptActiveDialog,
  activeDialog as request,
  cancelActiveDialog,
} from '@/services/feedback'

const value = ref('')
const error = ref('')
const controlRef = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
const errorId = `ui-prompt-error-${Math.random().toString(36).slice(2)}`

const promptOptions = computed<PromptOptions | null>(
  () => (request.value?.kind === 'prompt' ? request.value.options : null),
)
const confirmText = computed(() => request.value?.options.confirmText ?? '确定')
const cancelText = computed(() => request.value?.options.cancelText ?? '取消')

// 队列里连着两个对话框时 UiDialog 不会重新挂载，只能靠 request 变化自己重置状态。
watch(request, async (current) => {
  error.value = ''
  value.value = current?.kind === 'prompt' ? current.options.value ?? '' : ''
  if (!current) return
  await nextTick()
  if (current.kind !== 'prompt') return
  controlRef.value?.focus()
  controlRef.value?.select()
})

function accept(): void {
  const options = promptOptions.value
  if (!options) {
    acceptActiveDialog()
    return
  }

  const result = options.validate?.(value.value) ?? true
  if (result !== true) {
    error.value = result
    controlRef.value?.focus()
    return
  }
  acceptActiveDialog(value.value)
}

function cancel(): void {
  cancelActiveDialog()
}

/** UiDialog 的 Escape 与遮罩点击都会把 modelValue 置 false，等同于取消。 */
function handleToggle(open: boolean): void {
  if (!open) cancel()
}
</script>

<style scoped>
.ui-prompt {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.ui-prompt__message {
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  line-height: 1.6;
}

.ui-prompt__detail {
  margin: 0;
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
  line-height: 1.55;
}

.ui-prompt__field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.ui-prompt__label {
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-weight: 550;
}

.ui-prompt__control {
  width: 100%;
  height: var(--component-height);
  padding: 0 0.6rem;
  border: 1px solid var(--input);
  border-radius: var(--radius-component);
  background: var(--background);
  color: var(--foreground);
  font: inherit;
  font-size: var(--app-text-sm);
  transition: border-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}

.ui-prompt__control--multiline {
  height: auto;
  padding: 0.5rem 0.6rem;
  line-height: 1.6;
  resize: vertical;
}

.ui-prompt__control::placeholder {
  color: var(--foreground-subtle);
}

.ui-prompt__control:focus {
  border-color: var(--foreground-30);
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.ui-prompt__control[aria-invalid="true"] {
  border-color: var(--destructive);
}

.ui-prompt__error {
  color: var(--destructive-text);
  font-size: var(--app-text-xs);
}

@media (prefers-reduced-motion: reduce) {
  .ui-prompt__control {
    transition: none;
  }
}
</style>
