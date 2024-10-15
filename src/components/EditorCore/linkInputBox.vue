<template>
  <div class="link-input-overlay" :style="overlayStyle">
    <input
      ref="inputRef"
      v-model="url"
      placeholder="输入链接，回车确认"
      @keyup.enter="setLink"
    />
    <button @click="cancel" class="cancel-button">取消</button>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';

const props = defineProps({
  position: {
    type: Object,
    default: () => ({ top: 0, left: 0 })
  }
});

const emit = defineEmits(['set-link', 'cancel']);

const url = ref('');
const inputRef = ref(null);

const overlayStyle = computed(() => ({
  position: 'fixed',
  top: `${props.position.top}px`,
  left: `${props.position.left}px`,
  zIndex: 1000
}));

const setLink = () => {
  if (url.value.trim()) {
    emit('set-link', url.value);
    url.value = '';
  }
};

const cancel = () => {
  emit('cancel');
};

onMounted(() => {
  inputRef.value.focus();
});
</script>

<style scoped>
.link-input-overlay {
  background-color: #ffffff;
  border-radius: 4px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
  padding: 8px;
  display: flex;
  align-items: center;
}

input {
  width: 250px;
  padding: 8px 12px;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  font-size: 14px;
  outline: none;
  transition: border-color 0.2s;
  margin-right: 8px;
}

input:focus {
  border-color: #0066ff;
}

.cancel-button {
  padding: 8px 12px;
  background-color: #f5f5f5;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  transition: background-color 0.2s;
}

.cancel-button:hover {
  background-color: #e0e0e0;
}
</style>
