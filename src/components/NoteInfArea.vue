<template>
  <div class="note-overview-content" v-if="currentNote">
    <div v-if="editingSection" class="editing-section">
      <component :is="editingSection.component" :isEditing="true" @finishEditing="finishEditing" />
    </div>
    <div v-else class="sections-container">
      <div v-for="section in sections" :key="section.name" class="section-wrapper">
        <component :is="section.component" :isEditing="false" @startEditing="startEditing(section)" />
      </div>
    </div>
  </div>
  <div v-else class="empty-state">
    <p>No note selected</p>
  </div>
</template>

<script setup>
import { ref, computed, markRaw } from 'vue'
import { useNoteStore } from '@/store/noteStore'

import SummarySection from './NoteInfAreaSubcomponents/SummarySection.vue'
import RelatedChatsSection from './NoteInfAreaSubcomponents/RelatedChatsSection.vue'
import TagsSection from './NoteInfAreaSubcomponents/TagsSection.vue'

const noteStore = useNoteStore()
const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const sections = ref([
  { name: 'summary', title: '总结', component: markRaw(SummarySection) },
  { name: 'relatedChats', title: '相关对话', component: markRaw(RelatedChatsSection) },
  { name: 'tags', title: '标签', component: markRaw(TagsSection) },
])

const editingSection = ref(null)

function startEditing(section) {
  editingSection.value = section
}

function finishEditing() {
  editingSection.value = null
}
</script>

<style scoped>
.note-overview-content {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
}

.sections-container {
  padding-top: 10px;
  flex-grow: 1;
  display: flex;
  flex-wrap: nowrap;
  gap: 15px;
  overflow: hidden;
}

.section-wrapper {
  flex: 1 0 calc(25% - 15px);
  min-width: 200px;
  max-width: 300px;
  display: flex;
  flex-direction: column;
}

/* Adjust responsive breakpoints */
@media (max-width: 1200px) {
  .section-wrapper {
    flex: 1 0 calc(50% - 15px);
  }
}

@media (max-width: 900px) {
  .section-wrapper {
    flex: 1 0 100%;
  }
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  font-size: 16px;
  color: #999;
}

.editing-section {
  height: 100%;
  width: 100%;
}
</style>
