<template>
  <form
    class="link-popover"
    :style="overlayStyle"
    aria-label="添加网页链接"
    @mousedown.stop
    @submit.prevent="setLink"
  >
    <div class="link-popover__header">
      <div>
        <p class="link-popover__eyebrow">WEB LINK</p>
        <p class="link-popover__title">添加网页链接</p>
      </div>
      <button type="button" class="link-popover__close" aria-label="关闭" @click="cancel">
        ×
      </button>
    </div>
    <label class="link-popover__field">
      <span>链接地址</span>
      <input
        ref="inputRef"
        v-model="url"
        inputmode="url"
        autocomplete="url"
        :placeholder="placeholder"
        @keyup.esc="cancel"
      />
    </label>
    <div class="link-popover__actions">
      <span>Enter 确认 · Esc 取消</span>
      <button type="submit" class="link-popover__apply" :disabled="!url.trim()">
        应用链接
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { CSSProperties } from 'vue'

interface OverlayPosition {
  top: number
  left: number
}

const props = withDefaults(defineProps<{
  position: OverlayPosition
  selectedText?: string
}>(), {
  selectedText: '',
})

const emit = defineEmits<{
  'set-link': [url: string]
  cancel: []
}>()

const url = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

const overlayStyle = computed<CSSProperties>(() => {
  const editorCore = document.querySelector('.editor-core')
  const editorRect = editorCore?.getBoundingClientRect()
  const boxWidth = 360
  let left = props.position.left
  let transform = 'translateX(-50%)'

  if (left - (boxWidth / 2) < 24) {
    left = 24
    transform = 'translateX(0)'
  } else if (editorRect && left + (boxWidth / 2) > editorRect.width - 24) {
    left = editorRect.width - 24
    transform = 'translateX(-100%)'
  }

  return {
    top: `${props.position.top}px`,
    left: `${left}px`,
    transform,
  }
})

function normalizeUrl(value: string): string {
  const trimmed = value.trim()
  if (/^[a-z][a-z\d+.-]*:/i.test(trimmed) || trimmed.startsWith('#')) return trimmed
  return `https://${trimmed}`
}

function setLink(): void {
  if (!url.value.trim()) return
  emit('set-link', normalizeUrl(url.value))
  url.value = ''
}

function cancel(): void {
  emit('cancel')
  url.value = ''
}

const placeholder = computed(() => (
  props.selectedText
    ? `为“${props.selectedText.slice(0, 12)}${props.selectedText.length > 12 ? '…' : ''}”输入链接`
    : 'example.com 或 https://…'
))

onMounted(() => inputRef.value?.focus())
</script>

<style scoped>
.link-popover {
  position: absolute;
  z-index: var(--z-dropdown);
  box-sizing: border-box;
  width: min(360px, calc(100% - 32px));
  margin-top: 8px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-hero);
  color: var(--foreground);
}

.link-popover__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 7px 8px 8px;
}

.link-popover__eyebrow,
.link-popover__title {
  margin: 0;
}

.link-popover__eyebrow {
  margin-bottom: 2px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 750;
  letter-spacing: 0.12em;
}

.link-popover__title {
  font-size: var(--app-text-sm);
  font-weight: 680;
}

.link-popover__close {
  display: grid;
  width: 26px;
  height: 26px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
  font-size: var(--app-text-lg);
  line-height: 1;
}

.link-popover__close:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.link-popover__field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 5px 8px;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-weight: 620;
}

.link-popover__field input {
  box-sizing: border-box;
  width: 100%;
  height: var(--component-height);
  padding: 0 10px;
  border: 1px solid var(--input);
  border-radius: var(--radius-component);
  outline: none;
  background: transparent;
  color: var(--foreground);
  font: inherit;
  font-size: var(--app-text-sm);
  transition:
    border-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}

.link-popover__field input:focus {
  border-color: var(--ring);
  box-shadow: 0 0 0 2px var(--foreground-5);
}

.link-popover__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 8px 5px;
}

.link-popover__actions > span {
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.link-popover__apply {
  min-height: var(--component-height-sm);
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-component);
  background: var(--foreground);
  color: var(--background);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
}

.link-popover__apply:disabled {
  cursor: default;
  opacity: 0.4;
}

@media (prefers-reduced-motion: reduce) {
  .link-popover__field input {
    transition: none;
  }
}
</style>
