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
  
  <script>
  import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
  
  export default {
    props: nodeViewProps,
  
    components: {
      NodeViewWrapper,
      NodeViewContent,
    },
  
    mounted() {
      console.log('DragHandleComponent mounted')
    },
  }
  </script>
  
  <style lang="scss">
  .draggable-item {
    position: relative;
    padding-left: 24px; // Add padding to make room for the drag handle
    border: 1px solid red; // Temporary, for debugging

    &:hover .drag-handle {
      opacity: 1;
    }

    .drag-handle {
      position: absolute;
      left: 0; // Change this from -24px to 0
      top: 50%; // Center vertically
      transform: translateY(-50%); // Center vertically
      width: 16px; // Slightly increase width
      height: 24px; // Slightly increase height
      opacity: 1; // Changed from 0 to 1 for debugging
      background-color: blue; // Temporary, for debugging
      background-image: url('data:image/svg+xml;charset=UTF-8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 16"><path fill-opacity="0.2" d="M4 14c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zM2 6C.9 6 0 6.9 0 8s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6C.9 0 0 .9 0 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" /></svg>');
      background-repeat: no-repeat;
      background-size: contain;
      background-position: center;
      z-index: 10; // Ensure it's above other content
    }

    .content {
      margin-left: 0;
    }
  }
  </style>
