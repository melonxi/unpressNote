<template>
  <div class="toolbar main-area-toolbar">
    <el-tabs
      v-model="activeTab"  
      type="card" 
      closable  
      @tab-remove="removeTab" 
      @tab-click="switchTab"  
      class="tab-bar"  
    >
      <el-tab-pane
        v-for="note in openNotes" 
        :key="note.id"  
        :label="getTabLabel(note)"  
        :name="note.id ? note.id.toString() : ''" 
      >
      </el-tab-pane>
    </el-tabs>
    <div class="toolbar-buttons button-group">
      <el-tooltip content="新建笔记" placement="bottom">
        <el-button @click="createNewNote" type="primary" :icon="Plus" circle></el-button>
      </el-tooltip>
      <el-tooltip :content="showSidebar ? '隐藏侧边栏' : '显示侧边栏'" placement="bottom">
        <el-button 
          @click="toggleSidebar" 
          :icon="showSidebar ? Fold : Expand" 
          :class="{ 'is-active': showSidebar }"
          circle
        ></el-button>
      </el-tooltip>
      <el-tooltip :content="showAIBar ? '隐藏AI助手' : '显示AI助手'" placement="bottom">
        <el-button 
          @click="toggleAIBar" 
          :icon="Cpu"
          :class="{ 'is-active': showAIBar }"
          circle
        ></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { computed, inject, ref } from 'vue'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { Plus, Fold, Expand, Cpu } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const router = useRouter()
const noteHeaderHeight = inject('noteHeaderHeight')

const openNotes = computed(() => noteStore.openNotes || [])

const getTabLabel = (note) => {
  if (!note) return 'Untitled'
  const parentNote = noteStore.noteTreeMap[note.parent_id]
  return parentNote ? `${parentNote.title} > ${note.title}` : note.title
}

const activeTab = computed({
  get: () => noteStore.currentNoteId,
  set: (value) => noteStore.setCurrentNote(value)
})

const removeTab = async (targetName) => {
  const targetIndex = openNotes.value.findIndex(note => note.id === parseInt(targetName));
  if (targetIndex !== -1) {
    await noteStore.closeNote(parseInt(targetName));

    const newOpenNotes = openNotes.value;

    if (activeTab.value === targetName) {
      let nextTab;
      if (targetIndex < newOpenNotes.length) {
        nextTab = newOpenNotes[targetIndex];
      } else if (targetIndex > 0) {
        nextTab = newOpenNotes[targetIndex - 1];
      }
      if (nextTab) {
        noteStore.setCurrentNote(nextTab.id.toString());
        router.push(`/note/${nextTab.id}`);
      } else {
        noteStore.setCurrentNote(null);
        router.push('/');
      }
    }
  }
}

const switchTab = async (tab) => {
  const tabId = tab.props.name
  if (noteStore.currentNoteId !== tabId) {
    noteStore.setCurrentNote(tabId)
    router.push(`/note/${tabId}`)
  }
}

const createNewNote = async () => {
  try {
    const newNote = {
      title: 'New Note',
      content: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      parent_id: 0,
    }
    const addedNote = await noteStore.addNote(newNote)
    noteStore.openNote(addedNote)
    noteStore.setCurrentNote(addedNote.id.toString())
    router.push(`/note/${addedNote.id}`)
  } catch (error) {
    console.error('Error creating new note:', error)
  }
}

const showSidebar = inject('showSidebar')
const showAIBar = inject('showAIBar')
const toggleSidebar = inject('toggleSidebar')
const toggleAIBar = inject('toggleAIBar')

const isToggling = ref(false)

const handleToggleSidebar = () => {
  if (isToggling.value) return
  isToggling.value = true
  toggleSidebar()
  setTimeout(() => {
    isToggling.value = false
  }, 300) // 与动画持续时间相匹配
}

const handleToggleAIBar = () => {
  if (isToggling.value) return
  isToggling.value = true
  toggleAIBar()
  setTimeout(() => {
    isToggling.value = false
  }, 300) // 与动画持续时间相匹配
}

</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: v-bind(noteHeaderHeight);
  padding: 0 10px;
  background-color: white;
}

/* 移除其他按钮相关的样式，使用全局样式 */
</style>