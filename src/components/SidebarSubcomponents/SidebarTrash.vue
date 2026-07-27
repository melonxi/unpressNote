<template>
  <div class="sidebar-trash">
    <header class="trash-header">
      <template v-if="!hasSelection">
        <UiCheckbox
          boxed
          label="全选垃圾箱中的笔记"
          :model-value="isAllSelected"
          :disabled="!filteredNotes.length"
          @update:model-value="toggleSelectAll"
        />
        <UiSearchField v-model="filterText" placeholder="搜索垃圾箱" />
        <UiButton
          icon-only
          variant="ghost"
          title="清空垃圾箱"
          aria-label="清空垃圾箱"
          :disabled="!trashNotes.length"
          @click="emptyTrash"
        >
          <template #icon><Trash2 /></template>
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
          {{ selectedIds.length }} 项已选
        </UiCheckbox>
        <UiButton
          icon-only
          variant="danger"
          title="永久删除选中笔记"
          aria-label="永久删除选中笔记"
          @click="confirmBatchDelete"
        >
          <template #icon><Trash2 /></template>
        </UiButton>
        <UiButton
          icon-only
          variant="ghost"
          title="取消选择"
          aria-label="取消选择"
          @click="clearSelection"
        >
          <template #icon><X /></template>
        </UiButton>
      </template>
    </header>

    <div class="trash-container">
      <ul v-if="filteredNotes.length" class="trash-list" aria-label="垃圾箱中的笔记">
        <li
          v-for="note in filteredNotes"
          :key="note.id"
          class="trash-row"
          :class="{ 'is-selected': selectedSet.has(note.id) }"
        >
          <UiCheckbox
            :model-value="selectedSet.has(note.id)"
            :label="`选择 ${note.title}`"
            @update:model-value="toggleSelection(note.id)"
          />
          <FileText class="trash-row__icon" />
          <span class="trash-row__title" :title="note.title">{{ note.title }}</span>
          <time class="trash-row__time" :datetime="note.updated_at">
            {{ formatCompactDate(note.updated_at) }}
          </time>
          <span class="trash-row__actions">
            <button
              class="trash-row__action"
              type="button"
              :title="`恢复「${note.title}」`"
              :aria-label="`恢复「${note.title}」`"
              @click="restoreNote(note.id)"
            >
              <Redo2 />
            </button>
            <button
              class="trash-row__action"
              type="button"
              :title="`永久删除「${note.title}」`"
              :aria-label="`永久删除「${note.title}」`"
              @click="deleteNote(note.id)"
            >
              <Trash2 />
            </button>
          </span>
        </li>
      </ul>

      <div v-else-if="filterText" class="empty-state">
        <span class="empty-mark"><Search /></span>
        <strong>没有匹配的笔记</strong>
        <span>试试更短的关键词，或清除筛选。</span>
        <UiButton variant="ghost" @click="filterText = ''">清除搜索</UiButton>
      </div>

      <div v-else class="empty-state">
        <span class="empty-mark"><Trash2 /></span>
        <strong>垃圾箱为空</strong>
        <span>移到垃圾箱的笔记会出现在这里，可以恢复或永久删除。</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { FileText, Redo2, Search, Trash2, X } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { confirm, toast } from '@/services/feedback'
import { useNoteStore } from '@/store'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiSearchField from '@/components/ui/UiSearchField.vue'
import { formatCompactDate } from '@/utils/datetime'

/**
 * 垃圾箱。
 *
 * 这里原本用 el-tree 渲染，但 `noteStore.trashNotes` 是扁平数组，模板还把缩进设成 0、
 * 把展开图标隐掉 —— 实际是拿树当「带复选框的列表」用。改为普通列表后，
 * 过滤、全选和行内操作都不再需要通过组件实例方法（filter / setCheckedKeys）绕一圈。
 */

const noteStore = useNoteStore()
const filterText = ref('')
const selectedIds = ref<string[]>([])

const trashNotes = computed(() => noteStore.trashNotes)

const filteredNotes = computed(() => {
  const keyword = filterText.value.trim().toLowerCase()
  if (!keyword) return trashNotes.value
  return trashNotes.value.filter(note => note.title.toLowerCase().includes(keyword))
})

const selectedSet = computed(() => new Set(selectedIds.value))
const hasSelection = computed(() => selectedIds.value.length > 0)

// 全选以「当前可见的列表」为准：搜索后点全选，用户期望的是选中筛出来的那些。
const isAllSelected = computed(
  () => filteredNotes.value.length > 0
    && filteredNotes.value.every(note => selectedSet.value.has(note.id)),
)

const hasPartialSelection = computed(() => hasSelection.value && !isAllSelected.value)

function toggleSelectAll(): void {
  selectedIds.value = isAllSelected.value ? [] : filteredNotes.value.map(note => note.id)
}

function toggleSelection(noteId: string): void {
  selectedIds.value = selectedSet.value.has(noteId)
    ? selectedIds.value.filter(id => id !== noteId)
    : [...selectedIds.value, noteId]
}

function clearSelection(): void {
  selectedIds.value = []
}

/** 笔记离开垃圾箱后要从选中集合里摘掉，否则「N 项已选」会算上已经不存在的条目。 */
function forgetSelection(noteId: string): void {
  selectedIds.value = selectedIds.value.filter(id => id !== noteId)
}

async function restoreNote(noteId: string): Promise<void> {
  const accepted = await confirm({
    title: '恢复笔记',
    message: '确定要恢复这个笔记吗？',
    confirmText: '恢复',
  })
  if (!accepted) return

  try {
    await noteStore.restoreNoteFromTrash(noteId)
    forgetSelection(noteId)
    toast.success('笔记已恢复')
  } catch (error) {
    console.error('Failed to restore note:', error)
    toast.error('恢复笔记失败')
  }
}

async function deleteNote(noteId: string): Promise<void> {
  const accepted = await confirm({
    title: '永久删除笔记',
    message: '确定要永久删除这个笔记吗？',
    detail: '此操作不可逆。',
    confirmText: '永久删除',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await noteStore.deleteNote(noteId)
    forgetSelection(noteId)
    toast.success('笔记已永久删除')
  } catch (error) {
    console.error('Failed to delete note:', error)
    toast.error('删除笔记失败')
  }
}

async function emptyTrash(): Promise<void> {
  const accepted = await confirm({
    title: '清空垃圾箱',
    message: `确定要永久删除垃圾箱里的全部 ${trashNotes.value.length} 篇笔记吗？`,
    detail: '此操作不可逆。',
    confirmText: '清空',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await noteStore.emptyTrash()
    clearSelection()
    toast.success('垃圾箱已清空')
  } catch (error) {
    console.error('Failed to empty trash:', error)
    toast.error('清空垃圾箱失败')
  }
}

async function confirmBatchDelete(): Promise<void> {
  const accepted = await confirm({
    title: '永久删除笔记',
    message: `确定要永久删除这 ${selectedIds.value.length} 个笔记吗？`,
    detail: '此操作不可逆。',
    confirmText: '永久删除',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    for (const noteId of selectedIds.value) {
      await noteStore.deleteNote(noteId)
    }
    clearSelection()
    toast.success('笔记已永久删除')
  } catch (error) {
    console.error('批量删除笔记失败:', error)
    toast.error('删除笔记失败')
  }
}
</script>

<style scoped>
/* 刻意不写 height: 100% —— 侧栏的管理区高度跟内容走（见 SideBar.vue），
   这里撑满会把父容器反向顶到上限，垃圾箱只有三条时也占掉半屏。 */
.sidebar-trash {
  display: flex;
  width: 100%;
  min-height: 0;
  flex-direction: column;
}

.trash-header {
  display: flex;
  align-items: center;
  padding: 0.55rem 0.75rem 0.35rem;
  gap: 0.4rem;
}

.select-all {
  flex: 1;
}

.trash-container {
  min-height: 0;
  flex: 0 1 auto;
  overflow: auto;
  padding: 0.25rem 0.6rem 0.55rem;
}

.trash-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.trash-row {
  display: flex;
  align-items: center;
  min-height: var(--component-height);
  padding: 0.15rem 0.25rem;
  border-radius: var(--radius-component);
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  gap: 0.35rem;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard);
}

.trash-row:hover,
.trash-row:focus-within {
  background: var(--foreground-5);
  color: var(--foreground);
}

.trash-row.is-selected {
  background: var(--foreground-10);
}

.trash-row__icon {
  flex: 0 0 auto;
}

.trash-row__title {
  flex: 1;
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 垃圾箱里判断「这篇还要不要」几乎只靠时间，所以时间常驻；
   悬停时让位给恢复/删除按钮，避免行内挤三样东西。 */
.trash-row__time {
  flex: 0 0 auto;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-variant-numeric: tabular-nums;
}

.trash-row:hover .trash-row__time,
.trash-row:focus-within .trash-row__time {
  display: none;
}

.trash-row__actions {
  display: flex;
  align-items: center;
  visibility: hidden;
  opacity: 0;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.trash-row:hover .trash-row__actions,
.trash-row:focus-within .trash-row__actions {
  visibility: visible;
  opacity: 1;
}

.trash-row__action {
  display: inline-grid;
  width: 1.6rem;
  height: 1.6rem;
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: inherit;
  cursor: pointer;
  place-items: center;
}

.trash-row__action:hover {
  background: var(--foreground-10);
  color: var(--foreground);
}

.trash-row__action:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

/* 容器高度已改为跟内容走，空态自己给一个下限，否则会缩成一条。 */
.empty-state {
  display: flex;
  min-height: 9rem;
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

@media (prefers-reduced-motion: reduce) {
  .trash-row,
  .trash-row__actions {
    transition: none;
  }
}
</style>
