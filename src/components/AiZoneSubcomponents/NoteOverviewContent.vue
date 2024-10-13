<template>
  <div class="note-overview-content" v-if="currentNote">
    <SummarySection
      :currentNoteId="currentNoteId"
      :currentNote="currentNote"
      :noteOverview="noteOverview"
      @fetchNoteDetails="fetchNoteDetails"
    />

    <RelatedChatsSection
      :currentNoteId="currentNoteId"
    />

    <TagsSection
      :currentNoteId="currentNoteId"
      :noteTags="noteTags"
      :currentNote="currentNote"
      @fetchNoteDetails="fetchNoteDetails"
    />

    <FlashcardsSection
      :currentNoteId="currentNoteId"
      :noteOverview="noteOverview"
      @fetchNoteDetails="fetchNoteDetails"
    />
  </div>
  <div v-else class="empty-state">
    <p>No note selected</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useNoteStore } from '@/store/noteStore'
import { useTagStore } from '@/store/tagStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import SummarySection from './NoteOverviewSection/SummarySection.vue'
import RelatedChatsSection from './NoteOverviewSection/RelatedChatsSection.vue'
import TagsSection from './NoteOverviewSection/TagsSection.vue'
import FlashcardsSection from './NoteOverviewSection/FlashcardsSection.vue'

const noteStore = useNoteStore()
const tagStore = useTagStore()
const noteOverviewStore = useNoteOverviewStore()

const currentNoteId = computed(() => noteOverviewStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const noteTags = ref([])
const noteOverview = ref(null)

async function fetchNoteDetails() {
  if (currentNoteId.value) {
    await tagStore.fetchTags()
    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
    noteOverview.value = await noteOverviewStore.getNoteOverview(currentNoteId.value)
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
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 20px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
  overflow-y: auto;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  font-size: 16px;
  color: #999;
}
</style>