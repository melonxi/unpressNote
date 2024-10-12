<template>
  <div class="note-overview-content" v-if="currentNote">
    <h1>{{ currentNote.title }}</h1>
    <div class="note-details">
      <h2>Tags</h2>
      <div class="tags">
        <el-tag v-for="tag in noteTags" :key="tag.id">{{ tag.name }}</el-tag>
      </div>
      <h2>Overview</h2>
      <p>{{ noteOverview ? noteOverview.summary : 'No overview available' }}</p>
      <h2>Related Chats</h2>
      <ul>
        <li v-for="chat in relatedChats" :key="chat.id">{{ chat.title }}</li>
      </ul>
    </div>
  </div>
  <div v-else>
    <p>No note selected</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useNoteStore } from '@/store/noteStore'
import { useTagStore } from '@/store/tagStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'

const route = useRoute()
const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const noteOverviewStore = useNoteOverviewStore()

const currentNoteId = computed(() => noteOverviewStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const noteTags = ref([])
const noteOverview = ref(null)
const relatedChats = ref([])

async function fetchNoteDetails() {
  if (currentNoteId.value) {
    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
    noteOverview.value = await noteOverviewStore.getNoteOverview(currentNoteId.value)
    relatedChats.value = docChatStore.docChats.filter(chat => chat.noteId === currentNoteId.value)
  }
}

onMounted(() => {
  fetchNoteDetails()
})

watch(currentNoteId, () => {
  fetchNoteDetails()
})
</script>

<style scoped>
.note-overview-content {
  padding: 20px;
}

.note-details {
  margin-top: 20px;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}

h2 {
  margin-top: 16px;
  margin-bottom: 8px;
}

ul {
  list-style-type: none;
  padding-left: 0;
}

li {
  margin-bottom: 4px;
}
</style>
