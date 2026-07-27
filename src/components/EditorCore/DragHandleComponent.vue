<template>
    <node-view-wrapper class="draggable-item">
      <div
        class="drag-handle"
        contenteditable="false"
        draggable="true"
        data-drag-handle
      />
      <node-view-content class="content" />
    </node-view-wrapper>
  </template>
  
  <script setup lang="ts">
  import { onMounted } from 'vue'
  import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'

  defineProps(nodeViewProps)

  onMounted(() => {
    console.log('DragHandleComponent mounted')
  })
  </script>
  
  <style lang="scss">
  .draggable-item {
    position: relative;
    padding-left: 24px; // 给左侧的拖拽手柄留出位置

    &:hover .drag-handle {
      opacity: 1;
    }

    // 手柄图形取 Lucide 的 grip-vertical，和界面其余图标同一套画法。
    // 它是 CSS 背景图而不是组件，因为 TipTap 的 node view 在这里只给了一个空 div。
    .drag-handle {
      position: absolute;
      left: 0;
      top: 50%;
      transform: translateY(-50%);
      width: 16px;
      height: 24px;
      opacity: 0; // 默认隐身，鼠标移到这一块才浮现
      background-image: url('data:image/svg+xml;charset=UTF-8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="%23000" stroke-opacity="0.28" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/></svg>');
      background-repeat: no-repeat;
      background-size: contain;
      background-position: center;
      cursor: grab;
      transition: opacity var(--duration-fast) var(--ease-standard);
      z-index: var(--z-local);
    }

    .content {
      margin-left: 0;
    }
  }
  </style>
