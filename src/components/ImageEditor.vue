<template>
  <div v-if="showEditor" class="image-editor-overlay">
    <div class="image-editor">
      <h3>编辑图片</h3>
      <input v-model="imageUrl" placeholder="图片 URL" />
      <input v-model="imageAlt" placeholder="替代文本" />
      <div class="button-group">
        <button @click="applyChanges">应用</button>
        <button @click="closeEditor">取消</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

interface ImageEditorNode {
  attrs: { src: string; alt?: string }
}

interface ImageCommandChain {
  focus: () => ImageCommandChain
  setImage: (attrs: { src: string; alt: string }) => ImageCommandChain
  run: () => void
}

const props = defineProps<{
  editor: { chain: () => ImageCommandChain }
  node: ImageEditorNode | null
}>()
const emit = defineEmits<{ close: [] }>()

const showEditor = ref(false)
const imageUrl = ref('')
const imageAlt = ref('')

watch(() => props.node, (newNode) => {
  if (newNode) {
    showEditor.value = true;
    imageUrl.value = newNode.attrs.src;
    imageAlt.value = newNode.attrs.alt || '';
  }
}, { immediate: true })

const applyChanges = (): void => {
  props.editor.chain().focus().setImage({ src: imageUrl.value, alt: imageAlt.value }).run()
  closeEditor()
}

const closeEditor = (): void => {
  showEditor.value = false
  emit('close')
}
</script>

<style scoped>
.image-editor-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--overlay);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: var(--z-dropdown);
}

.image-editor {
  background-color: var(--background);
  padding: 20px;
  border-radius: 8px;
  box-shadow: var(--shadow-medium);
}

input {
  display: block;
  width: 100%;
  margin-bottom: 10px;
  padding: 5px;
}

.button-group {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>

