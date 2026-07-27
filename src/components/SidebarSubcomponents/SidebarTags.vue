<template>
  <div class="sidebar-tags">
    <header class="tags-header">
      <template v-if="!hasSelection">
        <UiCheckbox
          boxed
          label="全选标签"
          :model-value="isAllSelected"
          :disabled="!filteredTags.length"
          @update:model-value="toggleSelectAll"
        />
        <UiSearchField v-model="filterText" placeholder="搜索标签" />
        <UiButton
          icon-only
          variant="secondary"
          title="新建标签"
          aria-label="新建标签"
          @click="createTag"
        >
          <template #icon><Plus /></template>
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
          title="删除选中标签"
          aria-label="删除选中标签"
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

    <div class="tags-container">
      <div v-if="filteredTags.length" class="tag-cloud">
        <UiTag
          v-for="tag in filteredTags"
          :key="tag.id"
          interactive
          closable
          :selected="selectedSet.has(tag.id)"
          role="checkbox"
          tabindex="0"
          :aria-checked="selectedSet.has(tag.id)"
          @click="toggleSelection(tag.id)"
          @keydown.enter.prevent="toggleSelection(tag.id)"
          @keydown.space.prevent="toggleSelection(tag.id)"
          @close="deleteTag(tag)"
        >
          {{ tag.name }}<span class="tag-count">{{ usageCount(tag.id) }}</span>
        </UiTag>
      </div>

      <div v-else-if="filterText" class="empty-state">
        <span class="empty-mark"><Search /></span>
        <strong>没有匹配的标签</strong>
        <span>试试更短的关键词，或清除筛选。</span>
        <UiButton variant="ghost" @click="filterText = ''">清除搜索</UiButton>
      </div>

      <div v-else class="empty-state">
        <span class="empty-mark"><Tag /></span>
        <strong>还没有标签</strong>
        <span>标签用来横向串联笔记，可以在这里新建，也可以在笔记信息栏里添加。</span>
        <UiButton variant="primary" @click="createTag">新建标签</UiButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Plus, Search, Tag, Trash2, X } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { confirm, prompt, toast } from '@/services/feedback'
import { useTagStore, type TagRecord } from '@/store/tagStore'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiSearchField from '@/components/ui/UiSearchField.vue'
import UiTag from '@/components/ui/UiTag.vue'

/**
 * 标签管理。与垃圾箱/收藏夹共用头部结构，但内容区是标签云而非列表。
 *
 * 三处刻意的改动：
 *   1. 补搜索 —— 标签攒到几十个后，原来只能靠眼睛在标签云里找；
 *   2. 显示使用次数 —— 这一页的核心决策是「这个标签还有用吗」，
 *      没有计数只能靠猜，0 次的标签一眼就能清掉；
 *   3. 新建走 prompt 对话框，而不是常驻一个输入框 —— 头部因此能让位给搜索，
 *      且能在对话框内即时校验空名与重名，不必等 store 弹一条警告。
 */

const tagStore = useTagStore()
const filterText = ref('')
const selectedIds = ref<number[]>([])
/** tagId → 使用该标签的笔记数。 */
const usage = ref(new Map<number, number>())

const filteredTags = computed(() => {
  const keyword = filterText.value.trim().toLowerCase()
  if (!keyword) return tagStore.tags
  return tagStore.tags.filter(tag => tag.name.toLowerCase().includes(keyword))
})

const selectedSet = computed(() => new Set(selectedIds.value))
const hasSelection = computed(() => selectedIds.value.length > 0)

const isAllSelected = computed(
  () => filteredTags.value.length > 0
    && filteredTags.value.every(tag => selectedSet.value.has(tag.id)),
)

const hasPartialSelection = computed(() => hasSelection.value && !isAllSelected.value)

function usageCount(tagId: number): number {
  return usage.value.get(tagId) ?? 0
}

async function refreshUsage(): Promise<void> {
  try {
    const associations = await tagStore.getAllNoteTags()
    const counts = new Map<number, number>()
    for (const association of associations) {
      counts.set(association.tagId, (counts.get(association.tagId) ?? 0) + 1)
    }
    usage.value = counts
  } catch (error) {
    // 计数只是辅助信息，取不到就当 0，不该拦住整页渲染。
    console.error('读取标签使用次数失败:', error)
  }
}

onMounted(async () => {
  await tagStore.fetchTags()
  await refreshUsage()
})

function toggleSelectAll(): void {
  selectedIds.value = isAllSelected.value ? [] : filteredTags.value.map(tag => tag.id)
}

function toggleSelection(tagId: number): void {
  selectedIds.value = selectedSet.value.has(tagId)
    ? selectedIds.value.filter(id => id !== tagId)
    : [...selectedIds.value, tagId]
}

function clearSelection(): void {
  selectedIds.value = []
}

async function createTag(): Promise<void> {
  const name = await prompt({
    title: '新建标签',
    label: '标签名称',
    placeholder: '例如：产品设计',
    validate: (value) => {
      const trimmed = value.trim()
      if (!trimmed) return '标签名称不能为空'
      const exists = tagStore.tags.some(
        tag => tag.name.toLowerCase() === trimmed.toLowerCase(),
      )
      return exists ? '同名标签已存在' : true
    },
  })
  if (name === null) return

  try {
    await tagStore.addTag({ name: name.trim() })
    toast.success(`标签「${name.trim()}」已创建`)
  } catch (error) {
    console.error('新建标签失败:', error)
    toast.error('新建标签失败')
  }
}

async function deleteTag(tag: TagRecord): Promise<void> {
  const count = usageCount(tag.id)
  const accepted = await confirm({
    title: '删除标签',
    message: `确定要删除标签「${tag.name}」吗？`,
    // 已被使用的标签删除后会从那些笔记上一并移除，这个后果必须说清楚。
    detail: count > 0 ? `该标签正被 ${count} 篇笔记使用，删除后会从这些笔记上移除。` : undefined,
    confirmText: '删除',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await tagStore.deleteTag(tag.id)
    selectedIds.value = selectedIds.value.filter(id => id !== tag.id)
    await refreshUsage()
    toast.success('标签已删除')
  } catch (error) {
    console.error('删除标签失败:', error)
    toast.error('删除标签失败')
  }
}

async function confirmBatchDelete(): Promise<void> {
  const affected = selectedIds.value.reduce((total, id) => total + usageCount(id), 0)
  const accepted = await confirm({
    title: '删除标签',
    message: `确定要删除选中的 ${selectedIds.value.length} 个标签吗？`,
    detail: affected > 0
      ? `其中的标签共有 ${affected} 处笔记引用，删除后会从这些笔记上移除。`
      : undefined,
    confirmText: '删除',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await tagStore.batchDeleteTags(selectedIds.value)
    clearSelection()
    await refreshUsage()
    toast.success('选中的标签已删除')
  } catch (error) {
    console.error('批量删除标签失败:', error)
    toast.error('删除标签失败')
  }
}
</script>

<style scoped>
/* 与垃圾箱/收藏夹一致：高度由 SideBar 的管理区按内容分配。 */
.sidebar-tags {
  display: flex;
  width: 100%;
  min-height: 0;
  flex-direction: column;
}

.tags-header {
  display: flex;
  align-items: center;
  padding: 0.55rem 0.75rem 0.35rem;
  gap: 0.4rem;
}

.select-all {
  flex: 1;
}

.tags-container {
  min-height: 0;
  flex: 0 1 auto;
  overflow: auto;
  padding: 0.35rem 0.75rem 0.55rem;
}

.tag-cloud {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 0.35rem;
}

/* 使用次数跟在标签名后面，用更弱的字号与半透明色，
   避免在扫视标签名时被数字带偏。 */
.tag-count {
  /* 左右都留白：右侧不留的话数字会紧贴关闭按钮，既容易读成一体也容易误点。 */
  margin-inline: 0.3rem 0.15rem;
  font-size: var(--app-text-2xs);
  font-variant-numeric: tabular-nums;
  opacity: 0.65;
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
</style>
