<template>
  <div 
    class="link-input-overlay" 
    :style="overlayStyle"
    @mousedown.stop
  >
    <input
      ref="inputRef"
      v-model="noteId"
      :placeholder="placeholder"
      @keyup.enter="confirm"
      @keyup.esc="cancel"
      @blur="handleBlur"
    />
    <button @click="cancel" class="cancel-button">取消</button>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { CSSProperties } from 'vue'

interface OverlayPosition {
  top: number
  left: number
}

const props = withDefaults(defineProps<{
  position?: OverlayPosition
  selectedText?: string
}>(), {
  position: () => ({ top: 0, left: 0 }),
  selectedText: '',
})

const emit = defineEmits<{
  close: []
  confirm: [noteId: string]
}>()

const noteId = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

const overlayStyle = computed<CSSProperties>(() => {
  const editorCore = document.querySelector('.editor-core')
  const editorRect = editorCore?.getBoundingClientRect()
  const boxWidth = 320; // 链接框的总宽度（input + button + padding）
  
  let left = props.position.left;
  let transform = 'translateX(-50%)';
  
  // 检查左边界
  if (left - (boxWidth / 2) < 32) { // 32px 是编辑器的左内边距
    left = 32;
    transform = 'translateX(0)';
  }
  // 检查右边界
  else if (editorRect && left + (boxWidth / 2) > editorRect.width - 32) { // 32px 是编辑器的右内边距
    left = editorRect.width - 32;
    transform = 'translateX(-100%)';
  }

  return {
    top: `${props.position.top}px`,
    left: `${left}px`,
    transform
  }
})

const confirm = (): void => {
  if (noteId.value.trim()) {
    emit('confirm', noteId.value)
    noteId.value = ''
  }
}

const cancel = (): void => {
  emit('close')
  noteId.value = ''
}

const handleBlur = (): void => {
  // 如果有笔记ID，则确认；如果没有，则取消
  if (noteId.value.trim()) {
    confirm()
  } else {
    cancel()
  }
}

onMounted(() => {
  if (inputRef.value) {
    inputRef.value.focus()
  }
})

// 添加 placeholder 计算属性
const placeholder = computed(() => {
  return props.selectedText 
    ? `为"${props.selectedText.slice(0, 8)}${props.selectedText.length > 8 ? '...' : ''}"添加笔记链接` 
    : '输入笔记ID，回车确认';
})
</script>

<style scoped>
.link-input-overlay {
  position: absolute;
  background-color: var(--foreground-3);
  border-radius: 8px;
  box-shadow: 0 2px 8px color-mix(in oklch, var(--foreground) 15%, transparent);
  padding: 4px;
  z-index: 1000;
  display: flex;
  align-items: center;
  margin-top: 8px;
}

input {
  width: 250px;
  padding: 6px 12px;
  border: 1px solid var(--foreground-10);
  border-radius: 4px;
  font-size: 14px;
  outline: none;
  transition: all 0.3s;
  margin-right: 4px;
}

input:focus {
  border-color: var(--accent);
}

.cancel-button {
  padding: 6px 12px;
  background-color: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  color: var(--foreground-60);
  transition: all 0.3s;
}

.cancel-button:hover {
  background-color: var(--foreground-5);
}
</style>
