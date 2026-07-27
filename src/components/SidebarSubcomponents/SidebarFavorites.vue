<template>
  <div class="sidebar-favorites">
    <header class="favorites-header">
      <template v-if="!hasSelection">
        <UiCheckbox
          boxed
          label="全选收藏的笔记"
          :model-value="isAllSelected"
          :disabled="!filteredNotes.length"
          @update:model-value="toggleSelectAll"
        />
        <UiSearchField v-model="filterText" placeholder="搜索收藏" />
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
          variant="secondary"
          title="取消收藏选中笔记"
          aria-label="取消收藏选中笔记"
          @click="confirmBatchUnfavorite"
        >
          <template #icon><Star /></template>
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

    <div class="favorites-container">
      <ul v-if="filteredNotes.length" class="favorites-list" aria-label="收藏的笔记">
        <li
          v-for="note in filteredNotes"
          :key="note.id"
          class="favorite-row"
          :class="{
            'is-current': noteStore.currentNoteId === note.id,
            'is-selected': selectedSet.has(note.id),
          }"
          tabindex="0"
          @click="openNote(note)"
          @keydown.enter.self.prevent="openNote(note)"
          @keydown.space.self.prevent="openNote(note)"
        >
          <UiCheckbox
            :model-value="selectedSet.has(note.id)"
            :label="`选择 ${note.title}`"
            @click.stop
            @update:model-value="toggleSelection(note.id)"
          />
          <FileText class="favorite-row__icon" />
          <span class="favorite-row__title" :title="note.title">{{ note.title }}</span>
          <time class="favorite-row__time" :datetime="note.updated_at">
            {{ formatCompactDate(note.updated_at) }}
          </time>
          <button
            class="favorite-row__action"
            type="button"
            :title="`取消收藏「${note.title}」`"
            :aria-label="`取消收藏「${note.title}」`"
            @click.stop="unfavoriteNote(note.id)"
          >
            <Star />
          </button>
        </li>
      </ul>

      <div v-else-if="filterText" class="empty-state">
        <span class="empty-mark"><Search /></span>
        <strong>没有匹配的收藏</strong>
        <span>试试更短的关键词，或清除筛选。</span>
        <UiButton variant="ghost" @click="filterText = ''">清除搜索</UiButton>
      </div>

      <div v-else class="empty-state">
        <span class="empty-mark"><Star /></span>
        <strong>还没有收藏</strong>
        <span>在笔记行右侧点星标，收藏的笔记会集中出现在这里。</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { FileText, Search, Star, X } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { confirm, toast } from '@/services/feedback'
import { useNoteStore } from '@/store'
import type { NoteTreeItem } from '@/store/noteStore'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiSearchField from '@/components/ui/UiSearchField.vue'
import { formatCompactDate } from '@/utils/datetime'

/**
 * 收藏夹。与垃圾箱同构，两处差异：
 *   1. 行可点击打开笔记，因此需要 tabindex + Enter/Space 与「当前笔记」高亮；
 *   2. 单条取消收藏不设二次确认 —— 再点一次星标即可恢复，代价极低；
 *      批量才确认，因为一次影响 N 条且逐条撤销很烦。
 */

const noteStore = useNoteStore()
const filterText = ref('')
const selectedIds = ref<string[]>([])

const favoriteNotes = computed(() => noteStore.favoriteNotes)

const filteredNotes = computed(() => {
  const keyword = filterText.value.trim().toLowerCase()
  if (!keyword) return favoriteNotes.value
  return favoriteNotes.value.filter(note => note.title.toLowerCase().includes(keyword))
})

const selectedSet = computed(() => new Set(selectedIds.value))
const hasSelection = computed(() => selectedIds.value.length > 0)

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

/**
 * 原实现是 openNote + setCurrentNote + router.push 三连，其中后两者是多余的：
 * store 的 openNote 内部已经会 setCurrentNote，而笔记列表打开笔记也不 push 路由。
 */
function openNote(note: NoteTreeItem): void {
  void noteStore.openNoteById(note.id)
}

async function unfavoriteNote(noteId: string): Promise<void> {
  try {
    await noteStore.toggleFavorite(noteId)
    selectedIds.value = selectedIds.value.filter(id => id !== noteId)
  } catch (error) {
    console.error('取消收藏失败:', error)
    toast.error('取消收藏失败')
  }
}

async function confirmBatchUnfavorite(): Promise<void> {
  const accepted = await confirm({
    title: '取消收藏',
    message: `确定要取消收藏这 ${selectedIds.value.length} 个笔记吗？`,
    confirmText: '取消收藏',
  })
  if (!accepted) return

  try {
    for (const noteId of selectedIds.value) {
      await noteStore.toggleFavorite(noteId)
    }
    clearSelection()
    toast.success('已取消收藏')
  } catch (error) {
    console.error('批量取消收藏失败:', error)
    toast.error('取消收藏失败')
  }
}
</script>

<style scoped>
/* 与垃圾箱一致：不写 height: 100%，高度由 SideBar 的管理区按内容分配。 */
.sidebar-favorites {
  display: flex;
  width: 100%;
  min-height: 0;
  flex-direction: column;
}

.favorites-header {
  display: flex;
  align-items: center;
  padding: 0.55rem 0.75rem 0.35rem;
  gap: 0.4rem;
}

.select-all {
  flex: 1;
}

.favorites-container {
  min-height: 0;
  flex: 0 1 auto;
  overflow: auto;
  padding: 0.25rem 0.6rem 0.55rem;
}

.favorites-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.favorite-row {
  position: relative;
  display: flex;
  align-items: center;
  min-height: var(--component-height);
  padding: 0.15rem 0.25rem;
  border-radius: var(--radius-component);
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  cursor: pointer;
  gap: 0.35rem;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard);
}

.favorite-row:hover,
.favorite-row:focus-visible,
.favorite-row:focus-within,
.favorite-row.is-current {
  background: var(--foreground-5);
  color: var(--foreground);
  outline: none;
}

.favorite-row.is-current::before {
  position: absolute;
  top: 0.45rem;
  bottom: 0.45rem;
  left: 0;
  width: 0.16rem;
  border-radius: 999rem;
  background: var(--foreground);
  content: "";
}

.favorite-row.is-selected {
  background: var(--foreground-10);
}

.favorite-row__icon {
  flex: 0 0 auto;
}

.favorite-row__title {
  flex: 1;
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 时间常驻，且不像垃圾箱那样在悬停时让位：
   收藏夹的星标本身就是常驻的（它同时是「已收藏」的状态标记），
   悬停不会新增元素，藏掉时间只会让鼠标划过时数字闪一下。 */
.favorite-row__time {
  flex: 0 0 auto;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-variant-numeric: tabular-nums;
}

.favorite-row__action {
  display: inline-grid;
  width: 1.6rem;
  height: 1.6rem;
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--info-text);
  cursor: pointer;
  place-items: center;
}

.favorite-row__action:hover {
  background: var(--foreground-10);
}

.favorite-row__action:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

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
  .favorite-row {
    transition: none;
  }
}
</style>
