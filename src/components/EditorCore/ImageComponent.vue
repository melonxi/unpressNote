<template>
  <node-view-wrapper class="resizable-image">
    <img
      :src="node.attrs.src"
      :alt="node.attrs.alt"
      :title="node.attrs.title"
      :width="node.attrs.width"
      :height="node.attrs.height"
      @click="selectImage"
    />
    <div v-if="selected" class="image-controls">
      <el-button-group>
        <el-button size="small" @click="resizeImage('small')">小</el-button>
        <el-button size="small" @click="resizeImage('medium')">中</el-button>
        <el-button size="small" @click="resizeImage('large')">大</el-button>
        <el-button size="small" @click="resizeImage('original')">原始大小</el-button>
      </el-button-group>
    </div>
  </node-view-wrapper>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { ElButton, ElButtonGroup } from 'element-plus'

const props = defineProps(nodeViewProps)
const selected = ref(false)

const selectImage = () => {
  selected.value = !selected.value
}

const resizeImage = (size: 'small' | 'medium' | 'large' | 'original'): void => {
  let width
  switch (size) {
    case 'small':
      width = '25%'
      break
    case 'medium':
      width = '50%'
      break
    case 'large':
      width = '75%'
      break
    case 'original':
      width = '100%'
      break
  }
  props.updateAttributes({ width })
}
</script>

<style scoped>
.resizable-image {
  display: inline-block;
  position: relative;
}

.image-controls {
  position: absolute;
  top: 100%;
  left: 0;
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-component);
  padding: 5px;
  z-index: var(--z-local);
  box-shadow: 0 2px 12px 0 color-mix(in oklch, var(--foreground) 10%, transparent);
}

.image-controls .el-button-group {
  display: flex;
}

.image-controls .el-button {
  flex: 1;
}
</style>
