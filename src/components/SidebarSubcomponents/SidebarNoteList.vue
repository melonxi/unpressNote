<template>
  <div class="sidebar-note-list">
    <header class="note-list-header">
      <template v-if="!noteStore.isSelectionMode">
        <UiButton
          icon-only
          variant="ghost"
          title="选择多个笔记"
          aria-label="选择多个笔记"
          @click="noteStore.toggleSelectionMode"
        >
          <template #icon><Check /></template>
        </UiButton>
        <UiSearchField v-model="filterText" placeholder="搜索笔记">
          <template #trailing><kbd>⌘ K</kbd></template>
        </UiSearchField>
        <UiButton
          icon-only
          variant="secondary"
          title="新建根笔记"
          aria-label="新建根笔记"
          @click="createRootNote"
        >
          <template #icon><FilePlus /></template>
        </UiButton>
      </template>

      <template v-else>
        <UiCheckbox
          class="select-all"
          boxed
          :model-value="isAllSelected"
          :indeterminate="hasPartialSelection"
          @update:model-value="toggleSelectAll"
        >
          {{ noteStore.selectedNotes.length }} 项已选
        </UiCheckbox>
        <UiButton
          :variant="noteStore.selectedNotes.length ? 'danger' : 'ghost'"
          icon-only
          :title="noteStore.selectedNotes.length ? '移到垃圾箱' : '退出多选'"
          :aria-label="noteStore.selectedNotes.length ? '将选中笔记移到垃圾箱' : '退出多选'"
          @click="noteStore.selectedNotes.length ? batchMoveToTrash() : noteStore.toggleSelectionMode()"
        >
          <template #icon>
            <Trash2 v-if="noteStore.selectedNotes.length" />
            <X v-else />
          </template>
        </UiButton>
      </template>
    </header>

    <div class="tree-container">
      <ul v-if="filteredTree.length" class="note-tree" role="tree" aria-label="笔记列表">
        <SidebarNoteTreeItem
          v-for="note in filteredTree"
          :key="note.id"
          :note="note"
          :depth="0"
          :current-note-id="noteStore.currentNoteId"
          :selected-note-ids="noteStore.selectedNotes"
          :selection-mode="noteStore.isSelectionMode"
          :expanded-note-ids="visibleExpandedNodes"
          :processing-note-ids="noteStore.processingNotes"
          :knowledge-index-status="noteStore.knowledgeIndexSyncStatus"
          @open="openNote"
          @toggle-expanded="toggleExpanded"
          @toggle-selection="toggleSelection"
          @add-child="handleAddChildNote"
          @command="handleCommand"
          @drop-note="handleDrop"
        />
      </ul>

      <div v-else-if="filterText" class="empty-state">
        <span class="empty-mark"><Search /></span>
        <strong>没有匹配的笔记</strong>
        <span>试试更短的关键词，或清除筛选。</span>
        <UiButton variant="ghost" @click="filterText = ''">清除搜索</UiButton>
      </div>

      <div v-else class="empty-state">
        <span class="empty-mark"><StickyNote /></span>
        <strong>还没有笔记</strong>
        <span>创建第一篇笔记，开始整理想法。</span>
        <UiButton variant="primary" @click="createRootNote">新建笔记</UiButton>
      </div>
    </div>

  </div>
</template>

<script setup lang="ts">
import { Check, FilePlus, Search, StickyNote, Trash2, X } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { confirm, prompt, toast } from '@/services/feedback'
import { useNoteStore } from '@/store'
import type { TreeNote } from '@/store/noteStore'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiSearchField from '@/components/ui/UiSearchField.vue'
import SidebarNoteTreeItem from './SidebarNoteTreeItem.vue'
import type { NoteTreeCommand, NoteTreeDrop } from './SidebarNoteTreeItem.vue'
import { filterNoteTree, getAllNoteIds, resolveDropParentId } from './noteTreeView'

const noteStore = useNoteStore()
const filterText = ref('')

const filteredTree = computed(() => filterNoteTree(noteStore.treeData, filterText.value))
const visibleExpandedNodes = computed<Record<string, boolean>>(() => {
  if (!filterText.value.trim()) return noteStore.expandedNodes
  const expanded: Record<string, boolean> = {}
  const visit = (notes: TreeNote[]): void => {
    for (const note of notes) {
      if (note.children?.length) {
        expanded[note.id] = true
        visit(note.children)
      }
    }
  }
  visit(filteredTree.value)
  return expanded
})

const isAllSelected = computed(() => {
  const allNoteIds = getAllNoteIds(noteStore.treeData)
  const selected = new Set(noteStore.selectedNotes)
  return allNoteIds.length > 0 && allNoteIds.every(id => selected.has(id))
})

/** 部分选中时全选框走半选态，否则「已选 3 项」旁边是个空框，读起来是矛盾的。 */
const hasPartialSelection = computed(
  () => noteStore.selectedNotes.length > 0 && !isAllSelected.value,
)

function openNote(note: TreeNote): void {
  noteStore.openNoteById(note.id)
}

function toggleExpanded(note: TreeNote): void {
  noteStore.setExpandedNode(note.id, !noteStore.getExpandedNode(note.id))
  noteStore.saveExpandedState()
}

function toggleSelection(note: TreeNote): void {
  const selected = new Set(noteStore.selectedNotes)
  if (selected.has(note.id)) selected.delete(note.id)
  else selected.add(note.id)
  noteStore.setSelectedNotes([...selected])
}

async function handleAddChildNote(parentNote: TreeNote): Promise<void> {
  try {
    const createdNoteId = await noteStore.createNote(parentNote.id, '子笔记')
    noteStore.setExpandedNode(parentNote.id, true)
    noteStore.saveExpandedState()
    noteStore.openNoteById(createdNoteId)
    toast.success('子笔记已创建')
  } catch (error) {
    console.error('Failed to add child note:', error)
    toast.error('创建子笔记失败')
  }
}

async function handleCommand(command: NoteTreeCommand, note: TreeNote): Promise<void> {
  switch (command) {
    case 'favorite':
    case 'unfavorite':
      await noteStore.toggleFavorite(note.id)
      break
    case 'moveToTrash':
      await handleMoveToTrash(note)
      break
    case 'copyNoteId':
      await copyNoteId(note.id)
      break
    case 'addToKnowledgeBase':
    case 'removeFromKnowledgeBase':
      await noteStore.toggleKnowledgeBaseStatus(note.id)
      break
    case 'updateKnowledgeBase':
      try {
        await noteStore.syncKnowledgeIndexNow(note.id, 'manual')
        toast.success('知识库更新成功')
      } catch (error) {
        console.error('Failed to update knowledge base:', error)
        toast.error('知识库更新失败')
      }
      break
    case 'copyNote':
      await copyNote(note)
      break
    case 'renameNote':
      await renameNote(note)
      break
    case 'moveNote':
      await moveNote(note)
      break
  }
}

async function handleMoveToTrash(note: TreeNote): Promise<void> {
  try {
    await noteStore.moveNoteToTrashWithoutChildren(note.id)
    toast.success(`已移到垃圾箱：${note.title}`)
  } catch (error) {
    console.error('Failed to move note to trash:', error)
    toast.error('移动笔记到垃圾箱失败')
  }
}

async function handleDrop(drop: NoteTreeDrop): Promise<void> {
  try {
    await noteStore.moveNote(
      drop.draggedNoteId,
      resolveDropParentId(drop.targetNote, drop.dropType),
    )
    if (drop.dropType === 'inner') {
      noteStore.setExpandedNode(drop.targetNote.id, true)
      noteStore.saveExpandedState()
    }
    toast.success('笔记已移动')
  } catch (error) {
    console.error('Failed to move note:', error)
    toast.error('移动笔记失败')
  }
}

async function copyNoteId(noteId: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(noteId)
    toast.success('笔记 ID 已复制')
  } catch (error) {
    console.error('Failed to copy note ID:', error)
    toast.error('复制笔记 ID 失败')
  }
}

async function copyNote(note: TreeNote): Promise<void> {
  try {
    await noteStore.copyNote(note.id)
    toast.success('笔记副本已创建')
  } catch (error) {
    console.error('Failed to copy note:', error)
    toast.error('复制笔记失败')
  }
}

async function renameNote(note: TreeNote): Promise<void> {
  const title = await prompt({
    title: '重命名笔记',
    label: '笔记名称',
    value: note.title,
    validate: value => value.trim().length > 0 || '笔记名称不能为空',
  })
  if (title === null) return

  await noteStore.updateNoteInEditor(note.id, 'title', title.trim())
  toast.success(`已重命名为：${title.trim()}`)
}

async function moveNote(note: TreeNote): Promise<void> {
  const targetId = await prompt({
    title: '移动笔记',
    label: '目标笔记 ID',
    validate: value => /^[a-zA-Z0-9-]+$/.test(value) || '笔记 ID 格式不正确',
  })
  if (targetId === null) return

  try {
    await noteStore.moveNote(note.id, targetId)
    toast.success('笔记已移动')
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '移动笔记失败')
  }
}

function toggleSelectAll(): void {
  noteStore.setSelectedNotes(isAllSelected.value ? [] : getAllNoteIds(noteStore.treeData))
}

async function batchMoveToTrash(): Promise<void> {
  const accepted = await confirm({
    title: '移动到垃圾箱',
    message: `确定将选中的 ${noteStore.selectedNotes.length} 篇笔记移到垃圾箱吗？`,
    confirmText: '移到垃圾箱',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await noteStore.batchMoveToTrash(noteStore.selectedNotes)
    noteStore.setSelectedNotes([])
    noteStore.toggleSelectionMode()
    toast.success('选中的笔记已移到垃圾箱')
  } catch (error) {
    console.error('Failed to move notes to trash:', error)
    toast.error('移动笔记到垃圾箱失败')
  }
}

async function createRootNote(): Promise<void> {
  try {
    const newNoteId = await noteStore.createNote('0', '未命名笔记')
    noteStore.openNoteById(newNoteId)
  } catch (error) {
    console.error('Failed to create new note:', error)
    toast.error('创建笔记失败')
  }
}

onMounted(() => {
  noteStore.loadExpandedState()
})
</script>

<style scoped>
/* 高度由外层 flex 分配（SideBar 的 .note-list 拿 flex: 1），这里不能再写 height: 100%：
   那会让它在 flex 容器里声明「我要全高」，把上方的管理区挤压出滚动条。 */
.sidebar-note-list {
  display: flex;
  width: 100%;
  min-height: 0;
  flex-direction: column;
  background: transparent;
}

.note-list-header {
  display: flex;
  align-items: center;
  padding: 0.55rem 0.75rem 0.35rem;
  gap: 0.4rem;
}

/* 搜索框与全选框的形态由 UiSearchField / UiCheckbox 承担，这里只管在工具栏里占位。 */
.select-all {
  flex: 1;
}

.tree-container {
  min-height: 0;
  flex: 1;
  overflow: auto;
  padding: 0.25rem 0.6rem 0.55rem;
}

.note-tree {
  padding: 0;
  margin: 0;
}

.empty-state {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  line-height: 1.55;
  text-align: center;
}

.empty-state strong {
  margin: 0.75rem 0 0.25rem;
  color: var(--foreground);
  font-size: var(--app-text-sm);
}

.empty-state > :last-child {
  margin-top: 0.75rem;
}

.empty-mark {
  display: grid;
  width: 2.5rem;
  height: 2.5rem;
  place-items: center;
  border-radius: 0.8rem;
  background: var(--foreground-5);
  color: var(--foreground);
  font-size: var(--app-text-lg);
}

</style>
