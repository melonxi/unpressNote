<template>
  <div v-if="selectedImage" class="image-resizer">
    <span class="image-resizer__label">图片宽度</span>
    <input 
      type="range" 
      min="10" 
      max="200" 
      :value="imageScale" 
      @input="resizeImage" 
      class="image-scale-slider"
    >
    <span class="image-scale-value">{{ imageScale }}%</span>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

interface ImageDocumentNode {
  type: { name: string }
  attrs: { src?: unknown }
}

interface ImageEditor {
  state: {
    doc: {
      descendants: (callback: (node: ImageDocumentNode, position: number) => boolean | void) => void
    }
  }
  chain: () => {
    focus: () => {
      setNodeSelection: (position: number) => {
        updateAttributes: (name: string, attrs: { width: number; height: number }) => {
          run: () => void
        }
      }
    }
  }
}

const props = defineProps<{
  selectedImage: HTMLImageElement | null
  editor: ImageEditor
}>()

defineEmits<{ 'update:selectedImage': [image: HTMLImageElement | null] }>()

const originalWidth = ref(0)
const originalHeight = ref(0)
const imageScale = ref(100)
watch(() => props.selectedImage, (newImage) => {
  if (newImage) {
    originalWidth.value = newImage.naturalWidth;
    originalHeight.value = newImage.naturalHeight;
    imageScale.value = Math.round((newImage.width / originalWidth.value) * 100);
  }
})

const resizeImage = (event: Event): void => {
  const selectedImage = props.selectedImage
  if (!selectedImage) return;
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return

  const scale = Number(target.value)
  imageScale.value = scale

  const newWidth = Math.round((originalWidth.value * scale) / 100);
  const newHeight = Math.round((originalHeight.value * scale) / 100);

  selectedImage.style.width = `${newWidth}px`
  selectedImage.style.height = `${newHeight}px`

  if (props.editor) {
    const { state } = props.editor;
    let pos = -1
    state.doc.descendants((node, nodePos) => {
      if (node.type.name === 'image' && 
          node.attrs.src === selectedImage.getAttribute('src')) {
        pos = nodePos;
        return false
      }
    })

    if (pos > -1) {
      props.editor.chain()
        .focus()
        .setNodeSelection(pos)
        .updateAttributes('image', {
          width: newWidth,
          height: newHeight
        })
        .run()
    }
  }
}
</script>

<style scoped>
.image-resizer {
  display: flex;
  min-height: 38px;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
  background-color: var(--foreground-2);
  z-index: var(--z-dropdown);
}

.image-resizer__label {
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-weight: 620;
}

.image-scale-slider {
  width: 150px;
  margin: 0;
}

.image-scale-value {
  min-width: 34px;
  font-size: var(--app-text-xs);
  color: var(--foreground-subtle);
  font-variant-numeric: tabular-nums;
}

input[type="range"] {
  -webkit-appearance: none;
  width: 150px;
  height: 3px;
  border-radius: 999px;
  background: var(--foreground-20);
  outline: none;
}

input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%; 
  background: var(--foreground);
  box-shadow: 0 0 0 2px var(--background), var(--shadow-flat);
  cursor: pointer;
}

input[type="range"]::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--foreground);
  cursor: pointer;
}
</style>
