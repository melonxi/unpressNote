<template>
  <div class="resizable-image-wrapper" :style="wrapperStyle">
    <img
      :src="node.attrs.src"
      :alt="node.attrs.alt"
      :title="node.attrs.title"
      @click="selectImage"
      :style="imageStyle"
    />
    <div v-if="selected" class="resize-handles">
      <div class="resize-handle top-left" @mousedown="startResize('top-left')"></div>
      <div class="resize-handle top-right" @mousedown="startResize('top-right')"></div>
      <div class="resize-handle bottom-left" @mousedown="startResize('bottom-left')"></div>
      <div class="resize-handle bottom-right" @mousedown="startResize('bottom-right')"></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, type CSSProperties } from 'vue'

type ImageFloat = NonNullable<CSSProperties['float']>

type ImageNode = {
  attrs: {
    src?: string
    alt?: string
    title?: string
    width?: string
    height?: string
    float?: ImageFloat
  }
}

const props = defineProps<{
  node: ImageNode
  updateAttributes: (attrs: { float: ImageFloat }) => void
  selected: boolean
}>()

const width = ref(props.node.attrs.width || '100%')
const height = ref(props.node.attrs.height || 'auto')
const float = ref<ImageFloat>(props.node.attrs.float || 'none')

const wrapperStyle = computed(() => ({
  width: width.value,
  height: height.value,
  float: float.value,
}))

const imageStyle = computed<CSSProperties>(() => ({
  width: '100%',
  height: '100%',
  objectFit: 'contain',
}))

const selectImage = (): void => {
  // 通知编辑器选中了这个图片
};

const startResize = (_handle: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'): void => {
  // 实现调整大小的逻辑
};

// 实现调整位置的方法
const setFloat = (newFloat: ImageFloat): void => {
  float.value = newFloat
  props.updateAttributes({ float: newFloat })
}
</script>

<style scoped>
.resizable-image-wrapper {
  position: relative;
  display: inline-block;
}

.resize-handles {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
}

.resize-handle {
  position: absolute;
  width: 10px;
  height: 10px;
  background-color: white;
  border: 1px solid blue;
}

.top-left { top: -5px; left: -5px; cursor: nwse-resize; }
.top-right { top: -5px; right: -5px; cursor: nesw-resize; }
.bottom-left { bottom: -5px; left: -5px; cursor: nesw-resize; }
.bottom-right { bottom: -5px; right: -5px; cursor: nwse-resize; }
</style>

