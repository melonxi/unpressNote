<template>
  <div class="note-overview-content" v-if="currentNote">
    <draggable v-model="sections" item-key="name" @end="onDragEnd" class="draggable-container">
      <template #item="{ element }">
        <div class="section-wrapper">
          <component
            :is="element.component"
            @fetchNoteDetails="fetchNoteDetails"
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
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useTagStore } from '@/store/tagStore'

import SummarySection from './NoteOverviewSection/SummarySection.vue'
import RelatedChatsSection from './NoteOverviewSection/RelatedChatsSection.vue'
import TagsSection from './NoteOverviewSection/TagsSection.vue'
import FlashcardsSection from './NoteOverviewSection/FlashcardsSection.vue'

const noteTags = ref([])
const noteStore = useNoteStore()
const noteOverviewStore = useNoteOverviewStore()
const tagStore = useTagStore()
const currentNoteId = computed(() => noteOverviewStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const sections = ref([
  { name: 'summary', component: markRaw(SummarySection) },
  { name: 'relatedChats', component: markRaw(RelatedChatsSection) },
  { name: 'tags', component: markRaw(TagsSection) },
  { name: 'flashcards', component: markRaw(FlashcardsSection) },
])

const emit = defineEmits(['fetchNoteDetails'])

function onDragEnd() {
  // 可以在这里添加保存排序顺序的逻辑
}

function fetchNoteDetails() {
  // 实现获取笔记详情的逻辑
  // 可能需要调用 store 中的方法或发起 API 请求
  // 完成后，可能需要更新 currentNote
}

// 添加这个函数来打印关联表
async function printAssociationTable() {
  try {
    const allNotes = await noteStore.getAllNotes()
    const allTags = await tagStore.getAllTags()
    const allNoteTags = await tagStore.getAllNoteTags()

    console.log('All Notes:', allNotes)
    console.log('All Tags:', allTags)
    console.log('All Note-Tag Associations:', allNoteTags)

    // 创建一个更易读的关联表
    const associationTable = allNotes.map(note => {
      const noteTags = allNoteTags
        .filter(nt => nt.noteId === note.id)
        .map(nt => allTags.find(tag => tag.id === nt.tagId))
        .filter(tag => tag) // 移除未定义的标签

      return {
        noteId: note.id,
        noteTitle: note.title,
        tags: noteTags.map(tag => ({ id: tag.id, name: tag.name }))
      }
    })

    console.log('Association Table:', associationTable)
  } catch (error) {
    console.error('Error printing association table:', error)
  }
}

onMounted(async () => {
  await printAssociationTable()
})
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
