<template>
  <div class="note-overview-content" v-if="currentNote">
    <div class="sections-container">
      <div
        v-for="section in sections"
        :key="section.name"
        class="section-wrapper"
        :class="{ 'is-editing': editingSection?.name === section.name }"
      >
        <component
          :is="section.component"
          v-bind="section.editable ? editingBindings(section) : {}"
        />
      </div>
    </div>
  </div>
  <div v-else class="empty-state">
    <p>未选择笔记</p>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, markRaw, type Component } from 'vue'
import { useNoteStore } from '@/store/noteStore'

import SummarySection from './NoteInfAreaSubcomponents/SummarySection.vue'
import TagsSection from './NoteInfAreaSubcomponents/TagsSection.vue'
import FlashcardsSection from './NoteInfAreaSubcomponents/FlashcardsSection.vue'

const noteStore = useNoteStore()
const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => (
  currentNoteId.value ? noteStore.noteTreeMap[currentNoteId.value] : undefined
))

interface NoteInfoSection {
  name: 'summary' | 'tags' | 'flashcards'
  title: string
  component: Component
  editable: boolean
}

const sections = ref<NoteInfoSection[]>([
  { name: 'summary', title: '总结', component: markRaw(SummarySection), editable: true },
  { name: 'tags', title: '标签', component: markRaw(TagsSection), editable: true },
  { name: 'flashcards', title: '闪卡', component: markRaw(FlashcardsSection), editable: true },
])

const editingSection = ref<NoteInfoSection | null>(null)

function editingBindings(section: NoteInfoSection) {
  return {
    isEditing: editingSection.value?.name === section.name,
    onStartEditing: () => startEditing(section),
    onFinishEditing: finishEditing,
  }
}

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

/**
 * 纵向堆叠。
 *
 * 原先是 `flex-direction: row`（默认值）—— 那套横向等分是为改造前 MainArea 内部的
 * **底部横向面板**写的，宽度等于编辑器、高度很矮，四个 section 并排才合理。
 * P3.4 把本组件移到 280px 的侧栏后没改这里，于是四个 section 横向挤在 280px 里，
 * 每个约 65px。空笔记状态下只显示空态，所以这个问题一直没被看见。
 */
.sections-container {
  padding: 10px;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  min-height: 0;
}

.section-wrapper {
  /* 常态按内容高度，不等分 —— 抽屉里各 section 内容量差别很大 */
  flex: 0 0 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/**
 * 编辑态就地展开（布局文档 §9.4）。
 *
 * v0.1 计划改掉「编辑态独占全栏」但没有实施：此前是 `v-if="editingSection"` 整栏
 * 替换，编辑一个 section 时其余全部消失。在可收起的抽屉里这个落差比常驻栏更突兀，
 * 因此改为该 section 就地伸展、其余保持可见。
 */
.section-wrapper.is-editing {
  flex: 1 1 auto;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  font-size: var(--app-text-base);
  color: var(--foreground-muted);
}

</style>
