<template>
  <div class="card related-chats-section">
    <h3>Related Chats</h3>
    <ul class="related-chats-list">
      <li v-for="chat in relatedChats" :key="chat.id">{{ chat.title }}</li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'


const docChatStore = useDocChatStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNoteContent = computed(() => noteStore.noteContents[currentNoteId.value])
const relatedChats = computed(() => 
  docChatStore.docChats.filter(chat => chat.noteId === currentNoteId.value)
)
</script>

<style scoped>
.card {
  background-color: #fff;
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.24);
  padding: 16px;
  transition: all 0.3s cubic-bezier(.25,.8,.25,1);
}

.card:hover {
  box-shadow: 0 14px 28px rgba(0,0,0,0.25), 0 10px 10px rgba(0,0,0,0.22);
}

.card h3 {
  margin-top: 0;
  margin-bottom: 12px;
  font-size: 1.2em;
  color: #333;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.related-chats-list {
  list-style-type: none;
  padding: 0;
  margin: 0;
}

.related-chats-list li {
  padding: 8px 0;
  border-bottom: 1px solid #eee;
}

.related-chats-list li:last-child {
  border-bottom: none;
}
</style>
