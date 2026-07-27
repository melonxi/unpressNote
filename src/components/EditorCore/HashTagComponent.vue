<template>
  <node-view-wrapper class="hashtag-wrapper">
    <span :class="{ 'hashtag': true, 'hashtag-suggestion': !node.attrs.id }" contenteditable="false">
      #{{ node.attrs.label }}
    </span>
  </node-view-wrapper>
</template>

<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'

defineProps(nodeViewProps)
</script>

<style scoped>
.hashtag-wrapper {
  display: inline;
}

.hashtag {
  background-color: color-mix(in oklab, var(--accent) 12%, var(--background));
  color: var(--accent);
  border-radius: var(--radius-component);
  padding: 2px 4px;
  margin: 0 1px;
  font-weight: 500;
  font-size: 0.9em;
  transition: background-color 0.2s, color 0.2s;
}

.hashtag:hover {
  background-color: color-mix(in oklab, var(--accent) 22%, var(--background));
  color: color-mix(in oklab, var(--accent) 85%, var(--foreground));
}

.hashtag-suggestion {
  background-color: color-mix(in oklab, var(--info) 18%, var(--background));
  color: var(--info-text);
}
</style>
