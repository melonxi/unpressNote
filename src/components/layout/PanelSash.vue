<template>
  <SplitterResizeHandle class="panel-sash">
    <span class="panel-sash__line" />
  </SplitterResizeHandle>
</template>

<script setup lang="ts">
import { SplitterResizeHandle } from 'reka-ui'
</script>

<style scoped>
/**
 * 拖拽分隔条：8px 热区包住 2px 视觉线。
 *
 * 关键细节：sash 作为 flex item 插在两个面板之间时，父级的 gap 会生效两次
 * （面板↔sash、sash↔面板），视觉间距会变成 2 倍。用负 margin 抵消掉一半，
 * 让最终间距精确等于 --panel-gap。
 */
.panel-sash {
  position: relative;
  flex: 0 0 var(--sash-hit-width);
  width: var(--sash-hit-width);
  margin-left: calc(var(--panel-gap) / -2);
  margin-right: calc(var(--panel-gap) / -2);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: col-resize;
  background: transparent;
  border: none;
  padding: 0;
}

.panel-sash__line {
  width: var(--sash-line-width);
  height: 100%;
  border-radius: var(--sash-line-width);
  background-color: transparent;
  transition: background-color var(--duration-fast) var(--ease-standard);
}

.panel-sash:hover .panel-sash__line,
.panel-sash[data-resize-handle-active] .panel-sash__line {
  background-color: var(--foreground-20);
}

.panel-sash:focus-visible {
  outline: none;
}

.panel-sash:focus-visible .panel-sash__line {
  background-color: var(--accent);
}
</style>
