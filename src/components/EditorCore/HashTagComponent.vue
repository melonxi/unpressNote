<template>
  <node-view-wrapper class="hashtag-wrapper">
    <span :class="{ 'hashtag': true, 'hashtag-suggestion': !node.attrs.id }" contenteditable="false">
      #{{ node.attrs.label }}
    </span>
  </node-view-wrapper>
</template>

<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3'

defineProps<{
  node: { attrs: { id?: string; label?: string } }
}>()
</script>

<style scoped>
.hashtag-wrapper {
  display: inline;
}

.hashtag {
  background-color: #e1f5fe;
  color: #0288d1;
  border-radius: 3px;
  padding: 2px 4px;
  margin: 0 1px;
  font-weight: 500;
  font-size: 0.9em;
  transition: background-color 0.2s, color 0.2s;
}

.hashtag:hover {
  background-color: #b3e5fc;
  color: #01579b;
}

.hashtag-suggestion {
  background-color: #fff9c4;
  color: #fbc02d;
}
</style>
