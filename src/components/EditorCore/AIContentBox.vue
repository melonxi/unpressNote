<template>
  <teleport to="body">
    <div v-if="show" class="ai-content-box">
      <div class="ai-content-box__inner">
        <h3>{{ title }}</h3>
        <div v-if="loading" class="ai-content-box__loading">
          生成中...
        </div>
        <div v-else class="ai-content-box__content">
          {{ content }}
        </div>
        <div class="ai-content-box__actions">
          <button @click="$emit('close')">关闭</button>
          <button @click="$emit('insert')">插入内容</button>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script setup>
import { defineProps, defineEmits } from 'vue';

const props = defineProps({
  show: Boolean,
  title: String,
  content: String,
  loading: Boolean,
});

defineEmits(['close', 'insert']);
</script>

<style scoped>
.ai-content-box {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.5);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.ai-content-box__inner {
  background-color: white;
  padding: 20px;
  border-radius: 8px;
  width: 80%;
  max-width: 600px;
  max-height: 80vh;
  overflow-y: auto;
}

.ai-content-box__actions {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

.ai-content-box__actions button {
  margin-left: 10px;
}
</style>

