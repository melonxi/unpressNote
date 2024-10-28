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
  background-color: #f5f7fa; /* 匹配气泡菜单背景色 */
  border-radius: 8px; /* 匹配气泡菜单圆角 */
  box-shadow: 1px 1px 2px rgba(0, 0, 0, 0.3); /* 匹配气泡菜单阴影 */
  padding: 4px; /* 减小内边距 */
  display: flex;
  align-items: center;
}

input {
  width: 250px;
  padding: 6px 12px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  font-size: 14px;
  outline: none;
  transition: all 0.3s;
  margin-right: 4px;
}

input:focus {
  border-color: #409EFF;
}

.cancel-button {
  padding: 6px 12px;
  background-color: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  color: #606266;
  transition: all 0.3s;
}

.cancel-button:hover {
  background-color: #e6e8eb;
}
</style>
