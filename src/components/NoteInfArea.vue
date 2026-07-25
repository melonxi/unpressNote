<template>
  <div class="note-overview-content" v-if="currentNote">
    <transition name="fade" mode="out-in">
      <div v-if="editingSection" class="editing-section" :key="'editing'">
        <component :is="editingSection.component" :isEditing="true" @finishEditing="finishEditing" />
      </div>
      <div v-else class="sections-container" :key="'viewing'">
        <div v-for="section in sections" :key="section.name" class="section-wrapper">
          <component :is="section.component" :isEditing="false" @startEditing="startEditing(section)" />
        </div>
      </div>
    </transition>
  </div>
  <div v-else class="empty-state">
    <p>未选择笔记</p>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, markRaw, type Component } from 'vue'
import { useNoteStore } from '@/store/noteStore'

import SummarySection from './NoteInfAreaSubcomponents/SummarySection.vue'
import RelatedChatsSection from './NoteInfAreaSubcomponents/RelatedChatsSection.vue'
import TagsSection from './NoteInfAreaSubcomponents/TagsSection.vue'
import FlashcardsSection from './NoteInfAreaSubcomponents/FlashcardsSection.vue'

const noteStore = useNoteStore()
const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => (
  currentNoteId.value ? noteStore.noteTreeMap[currentNoteId.value] : undefined
))

interface NoteInfoSection {
  name: 'summary' | 'tags' | 'flashcards' | 'relatedChats'
  title: string
  component: Component
}

const sections = ref<NoteInfoSection[]>([
  { name: 'summary', title: '总结', component: markRaw(SummarySection) },
  { name: 'tags', title: '标签', component: markRaw(TagsSection) },
  { name: 'flashcards', title: '闪卡', component: markRaw(FlashcardsSection) },
  { name: 'relatedChats', title: '相关对话', component: markRaw(RelatedChatsSection) },
])

const editingSection = ref<NoteInfoSection | null>(null)

function startEditing(section: NoteInfoSection): void {
  editingSection.value = section
}

function finishEditing(): void {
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
  padding-left: 10px;
  padding-right: 10px;
  padding-top: 10px;
  flex: 1;  /* 使用 flex: 1 替代 flex-grow: 1 */
  display: flex;
  flex-wrap: nowrap;
  gap: 15px;
  overflow: hidden;
  min-height: 0; /* 添加这一行 */
}

.section-wrapper {
  flex: 1;
  min-width: 0;
  max-width: none;
  display: flex;
  flex-direction: column;
  min-height: 0; /* 添加这一行 */
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  font-size: var(--app-text-base);
  color: var(--foreground-muted);
}

.editing-section {
  padding-left: 10px;
  padding-right: 10px;
  padding-top: 10px;
  height: 100%;
  width: 100%;
}

/* 添加过渡动画样式 */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.fade-enter-to,
.fade-leave-from {
  opacity: 1;
}
</style>
