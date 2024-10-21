<template>
  <div v-if="isOpen" class="modal-overlay">
    <div class="modal-content">
      <h3>Add Note Link</h3>
      <input v-model="noteId" placeholder="Enter note ID" @keyup.enter="confirm" />
      <div class="modal-actions">
        <button @click="cancel">Cancel</button>
        <button @click="confirm">Confirm</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';

const props = defineProps({
  isOpen: Boolean,
});

const emit = defineEmits(['close', 'confirm']);

const noteId = ref('');

const confirm = () => {
  emit('confirm', noteId.value);
  noteId.value = '';
};

const cancel = () => {
  emit('close');
  noteId.value = '';
};
</script>

<style scoped>
.modal-overlay {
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

.modal-content {
  background-color: white;
  padding: 20px;
  border-radius: 5px;
  width: 300px;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 20px;
}

.modal-actions button {
  margin-left: 10px;
}
</style>

