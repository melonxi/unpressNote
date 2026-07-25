<template>
  <div class="panel-shell" :class="`panel-shell--${edge}`">
    <slot />
  </div>
</template>

<script setup lang="ts">
/**
 * 面板外壳：统一承担圆角、阴影与背景。
 *
 * 设计要点（见 docs/next/frontend-design-system.md §4.1）：
 * 贴窗口边缘的角用较大的 --panel-radius-edge（macOS 原生窗口圆角更大），
 * 面板之间的内部角用较小的 --panel-radius-inner。这个内外反差是视觉辨识度的来源。
 */
withDefaults(defineProps<{
  /** 该面板哪一侧贴着窗口边缘 */
  edge?: 'left' | 'right' | 'both' | 'none'
}>(), {
  edge: 'none',
})
</script>

<style scoped>
.panel-shell {
  height: 100%;
  width: 100%;
  overflow: hidden;
  background-color: var(--background);
  box-shadow: var(--shadow-flat);
  border-radius: var(--panel-radius-inner);
}

.panel-shell--left {
  border-top-left-radius: var(--panel-radius-edge);
  border-bottom-left-radius: var(--panel-radius-edge);
}

.panel-shell--right {
  border-top-right-radius: var(--panel-radius-edge);
  border-bottom-right-radius: var(--panel-radius-edge);
}

.panel-shell--both {
  border-radius: var(--panel-radius-edge);
}
</style>
