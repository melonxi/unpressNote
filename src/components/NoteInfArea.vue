<template>
  <div class="note-overview-content" v-if="currentNote">
    <draggable v-model="sections" item-key="name" @end="onDragEnd" class="draggable-container">
      <template #item="{ element }">
        <div class="section-wrapper">
          <component
            :is="element.component"
          />
        </div>
      </template>
    </draggable>
  </div>
  <div v-else class="empty-state">
    <p>No note selected</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, markRaw } from 'vue'
import draggable from 'vuedraggable'
import { useNoteStore } from '@/store/noteStore'


import SummarySection from './NoteInfAreaSubcomponents/SummarySection.vue'
import RelatedChatsSection from './NoteInfAreaSubcomponents/RelatedChatsSection.vue'
import TagsSection from './NoteInfAreaSubcomponents/TagsSection.vue'
import FlashcardsSection from './NoteInfAreaSubcomponents/FlashcardsSection.vue'


const noteTags = ref([])
const noteStore = useNoteStore()
const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const sections = ref([
  { name: 'summary', component: markRaw(SummarySection) },
  { name: 'relatedChats', component: markRaw(RelatedChatsSection) },
  { name: 'tags', component: markRaw(TagsSection) },
  { name: 'flashcards', component: markRaw(FlashcardsSection) },
])


function onDragEnd() {
  // 可以在这里添加保存排序顺序的逻辑
}


</script>

<style scoped>
.note-overview-content {
  padding: 20px;
  height: 100%;
  display: flex;
  flex-direction: column;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
  overflow-y: auto;
}

.draggable-container {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.section-wrapper {
  width: 100%;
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
