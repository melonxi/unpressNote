<template>
  <UiToastStack />
  <UiPromptDialog />
</template>

<script setup lang="ts">
/**
 * 统一反馈层的唯一宿主，在 App.vue 里挂一次即可。
 * 业务代码通过 @/services/feedback 的 toast / confirm / prompt 触发，不直接用这些组件。
 */
import UiPromptDialog from './UiPromptDialog.vue'
import UiToastStack from './UiToastStack.vue'
</script>
