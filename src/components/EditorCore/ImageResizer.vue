<template>
  <div v-if="selectedImage" class="image-resizer">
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
  position: relative;
  background-color: color-mix(in oklch, var(--background) 80%, transparent);
  padding: 5px;
  border-radius: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 3px color-mix(in oklch, var(--foreground) 10%, transparent);
  z-index: 1000;
  margin-bottom: 10px;
}

.image-scale-slider {
  width: 150px;
  margin-right: 10px;
}

.image-scale-value {
  font-size: 12px;
  color: var(--foreground);
}

input[type="range"] {
  -webkit-appearance: none;
  width: 100%;
  height: 5px;
  border-radius: 5px;  
  background: var(--foreground-20);
  outline: none;
  opacity: 0.7;
  transition: opacity .2s;
}

input[type="range"]:hover {
  opacity: 1;
}

input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 50%; 
  background: var(--accent);
  cursor: pointer;
}

input[type="range"]::-moz-range-thumb {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--accent);
  cursor: pointer;
}
</style>

