<template>
  <Teleport to="body">
    <Transition name="ui-dialog">
      <div
        v-if="modelValue"
        class="ui-dialog__backdrop"
        role="presentation"
        @mousedown.self="requestClose"
      >
        <section
          ref="dialogRef"
          class="ui-dialog"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :style="{ '--ui-dialog-width': width }"
          tabindex="-1"
          @keydown="handleKeydown"
        >
          <header class="ui-dialog__header">
            <Heading2 :id="titleId">{{ title }}</Heading2>
            <button class="ui-dialog__close" type="button" aria-label="关闭" @click="requestClose">
              <X />
            </button>
          </header>
          <div class="ui-dialog__body"><slot /></div>
          <footer v-if="$slots.footer" class="ui-dialog__footer"><slot name="footer" /></footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
const props = withDefaults(defineProps<{
  modelValue: boolean
  title: string
  width?: string
  closeOnBackdrop?: boolean
}>(), {
  width: 'min(30rem, calc(100vw - 2rem))',
  closeOnBackdrop: true,
})

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const dialogRef = ref<HTMLElement | null>(null)
const titleId = `ui-dialog-title-${Math.random().toString(36).slice(2)}`
let previousFocus: HTMLElement | null = null

function requestClose(event?: Event): void {
  if (event?.currentTarget === event?.target && !props.closeOnBackdrop) return
  emit('update:modelValue', false)
}

function focusableElements(): HTMLElement[] {
  if (!dialogRef.value) return []
  return Array.from(dialogRef.value.querySelectorAll<HTMLElement>(
    'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
  ))
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    requestClose()
    return
  }
  if (event.key !== 'Tab') return

  const focusable = focusableElements()
  if (!focusable.length) {
    event.preventDefault()
    dialogRef.value?.focus()
    return
  }
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(() => props.modelValue, async (isOpen) => {
  if (isOpen) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.body.style.overflow = 'hidden'
    await nextTick()
    // DOM 顺序里第一个可聚焦元素是右上角关闭按钮，对输入型对话框是错的落点。
    // 内容区可以用 data-autofocus 指定真正该聚焦的控件。
    const preferred = dialogRef.value?.querySelector<HTMLElement>('[data-autofocus]')
    ;(preferred ?? focusableElements()[0])?.focus()
    if (!document.activeElement || document.activeElement === document.body) dialogRef.value?.focus()
  } else {
    document.body.style.overflow = ''
    previousFocus?.focus()
  }
})

onBeforeUnmount(() => {
  document.body.style.overflow = ''
})
</script>

<style scoped>
.ui-dialog__backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  display: grid;
  padding: 1rem;
  place-items: center;
  background: var(--overlay);
  backdrop-filter: blur(0.35rem);
}

.ui-dialog {
  width: var(--ui-dialog-width);
  max-height: calc(100vh - 2rem);
  overflow: hidden;
  border-radius: var(--radius-overlay);
  background: var(--background);
  color: var(--foreground);
  box-shadow: var(--shadow-hero);
}

.ui-dialog:focus {
  outline: none;
}

.ui-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 3.25rem;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--border);
}

.ui-dialog__header h2 {
  margin: 0;
  font-size: var(--app-text-sm);
  font-weight: 650;
}

.ui-dialog__close {
  display: grid;
  width: var(--component-height-sm);
  height: var(--component-height-sm);
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
}

.ui-dialog__close:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.ui-dialog__close:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.ui-dialog__body {
  max-height: calc(100vh - 10rem);
  overflow-y: auto;
  padding: 1rem;
}

.ui-dialog__footer {
  display: flex;
  justify-content: flex-end;
  padding: 0.75rem 1rem;
  border-top: 1px solid var(--border);
  gap: 0.5rem;
}

.ui-dialog-enter-active,
.ui-dialog-leave-active {
  transition: opacity var(--duration-base) var(--ease-standard);
}

.ui-dialog-enter-active .ui-dialog,
.ui-dialog-leave-active .ui-dialog {
  transition:
    opacity var(--duration-base) var(--ease-standard),
    transform var(--duration-base) var(--ease-standard);
}

.ui-dialog-enter-from,
.ui-dialog-leave-to {
  opacity: 0;
}

.ui-dialog-enter-from .ui-dialog,
.ui-dialog-leave-to .ui-dialog {
  opacity: 0;
  transform: translateY(0.5rem) scale(0.985);
}

@media (prefers-reduced-motion: reduce) {
  .ui-dialog-enter-active,
  .ui-dialog-leave-active,
  .ui-dialog-enter-active .ui-dialog,
  .ui-dialog-leave-active .ui-dialog {
    transition: none;
  }
}
</style>
