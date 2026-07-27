<template>
  <div class="ai-history-list">
    <div class="search-container">
      <UiSearchField v-model="filterText" placeholder="搜索会话" />
    </div>
    <div class="tree-container">
      <ul v-if="filteredChats.length" class="session-list" aria-label="会话列表">
        <li
          v-for="chat in filteredChats"
          :key="chat.id"
          class="session-row"
          :class="{
            'is-selected': docChatStore.currentDocChatId === chat.id,
            'is-multi-selected': docChatStore.selectedDocChats.includes(chat.id),
          }"
        >
          <button class="session-row__button" type="button" @click="handleDocNodeClick(chat)">
            <UiCheckbox
              v-if="docChatStore.isSelectionMode"
              class="session-row__checkbox"
              :model-value="docChatStore.selectedDocChats.includes(chat.id)"
              :label="`选择 ${chat.title}`"
              @click.stop
              @update:model-value="toggleChatSelection(chat.id)"
            />
            <span class="session-row__icon">
              <MessagesSquare />
            </span>

            <span class="session-row__body">
              <span class="session-row__title-line">
                <span class="session-row__title" :title="chat.title">{{ chat.title }}</span>
                <!-- craft 的 titleTrailing：常驻显示时间，悬停时让位给「更多」按钮。 -->
                <time class="session-row__time" :datetime="chat.updated_at">
                  {{ formatCompactDate(chat.updated_at) }}
                </time>
              </span>
              <span v-if="previewOf(chat)" class="session-row__preview">{{ previewOf(chat) }}</span>
            </span>
          </button>

          <details class="session-menu" @click.stop @toggle="handleToggle">
            <summary class="session-row__action" title="更多操作" aria-label="更多操作">
              <EllipsisVertical />
            </summary>
            <div class="session-menu__content">
              <button type="button" @click="runCommand('rename', chat, $event)">
                <FilePenLine />重命名
              </button>
              <span class="session-menu__separator" />
              <button type="button" class="is-danger" @click="runCommand('delete', chat, $event)">
                <Trash2 />删除
              </button>
            </div>
          </details>
        </li>
      </ul>

      <div v-else-if="filterText" class="empty-state">
        <span class="empty-mark"><MessagesSquare /></span>
        <strong>没有匹配的会话</strong>
        <span>试试更短的关键词，或清除筛选。</span>
        <UiButton variant="ghost" @click="filterText = ''">清除搜索</UiButton>
      </div>

      <div v-else class="empty-state">
        <span class="empty-mark"><MessagesSquare /></span>
        <strong>还没有会话</strong>
        <span>点击右上角新建，把一个目标交给 Agent。</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { EllipsisVertical, FilePenLine, MessagesSquare, Trash2 } from 'lucide-vue-next'
import { ref, computed, watch } from 'vue'
import { useDocChatStore, type DocChatRecord } from '@/store/docChatStore'
import { confirm, prompt, toast } from '@/services/feedback'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiSearchField from '@/components/ui/UiSearchField.vue'
import { formatCompactDate } from '@/utils/datetime'
import { buildSessionPreview } from './sessionPreview'
import { useDetailsMenu } from '@/composables/useDetailsMenu'

/** 与笔记列表的行内菜单同一形态：原生 <details>，点外面才收。 */
const { handleToggle, closeFrom } = useDetailsMenu()

const docChatStore = useDocChatStore()
const filterText = ref('')

interface DocTreeItem {
  id: string
  title: string
}

const filteredChats = computed(() => {
  const keyword = filterText.value.trim().toLowerCase()
  if (!keyword) return docChatStore.docChats
  return docChatStore.docChats.filter(chat => chat.title.toLowerCase().includes(keyword))
})

/**
 * craft 的 SessionItem 在标题下渲染 previewText（最后一条消息的摘要）。
 * 只有标题的列表在会话变多后几乎无法区分，这里取最后一条消息的首行。
 */
function previewOf(chat: DocChatRecord): string {
  const last = chat.messages?.[chat.messages.length - 1]
  return buildSessionPreview(last?.content || chat.summary || '')
}

const handleDocNodeClick = (chat: DocTreeItem): void => {
  docChatStore.setCurrentDocChat(chat.id)
}

function toggleChatSelection(chatId: string): void {
  const selected = docChatStore.selectedDocChats
  docChatStore.setSelectedDocChats(
    selected.includes(chatId) ? selected.filter(id => id !== chatId) : [...selected, chatId],
  )
}

async function runCommand(command: string, chat: DocTreeItem, event: MouseEvent): Promise<void> {
  closeFrom(event)

  if (command === 'rename') await handleRenameDocChat(chat)
  else if (command === 'delete') await handleDeleteDocChat(chat.id)
}

const handleDeleteDocChat = async (chatId: string) => {
  const accepted = await confirm({
    title: '删除文档聊天记录',
    message: '确定要删除这个文档聊天记录吗？',
    confirmText: '删除',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await docChatStore.deleteDocChat(chatId)
    toast.success('文档聊天记录已删除')
  } catch (error) {
    console.error('Failed to delete doc chat:', error)
    toast.error('删除文档聊天记录失败')
  }
}

/* 选中态与高亮不再需要回写组件实例（el-tree 的 setCurrentKey / setCheckedKeys）——
   自研列表直接由 store 的 currentDocChatId / selectedDocChats 驱动，
   退出多选时的清空也由 AiHistoryToolBar 改 store 即可。 */
watch(() => docChatStore.isSelectionMode, (isSelectionMode) => {
  if (!isSelectionMode) docChatStore.setSelectedDocChats([])
})

const handleRenameDocChat = async (chat: DocTreeItem) => {
  const title = await prompt({
    title: '重命名聊天',
    label: '聊天名称',
    value: chat.title,
    validate: value => value.trim().length > 0 || '聊天名称不能为空',
  })
  if (title === null) return

  try {
    await docChatStore.updateDocChatTitle(chat.id, title.trim())
    toast.success('聊天已重命名')
  } catch (error) {
    console.error('重命名聊天失败:', error)
    toast.error('重命名聊天失败')
  }
}

</script>

<style scoped>
/* 会话列表对齐 craft 的 EntityRow（apps/electron/.../ui/entity-row.tsx）：
   行是 pl-2 pr-4 py-3 的 rounded-[8px] 按钮，选中时左缘一条 2px 强调条 +
   3% 染色底，标题下一行是最后一条消息的预览。
   原实现是 el-tree（数据本就是扁平数组），且整块样式里大半是已失效的
   el-tree / el-tabs 深度选择器，一并清掉。 */
.ai-history-list {
  display: flex;
  width: 100%;
  height: 100%;
  flex-direction: column;
}

.search-container {
  display: flex;
  flex-shrink: 0;
  padding: 0.7rem 0.75rem 0;
}

.tree-container {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  padding: 0.55rem 0.5rem;
  overflow-y: auto;
  background-color: transparent;
}

.session-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.session-row {
  position: relative;
  display: flex;
  align-items: stretch;
  border-radius: var(--radius-overlay);
  transition: background-color var(--duration-fast) var(--ease-standard);
}

.session-row:hover {
  background: var(--foreground-3);
}

.session-row.is-selected,
.session-row.is-multi-selected {
  background: var(--foreground-5);
}

/* craft 的选中指示条：absolute left-0 inset-y-0 w-[2px]。 */
.session-row.is-selected::before,
.session-row.is-multi-selected::before {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 2px;
  border-radius: 999rem;
  background: var(--foreground);
  content: "";
}

.session-row__button {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: flex-start;
  padding: 0.5rem 0.25rem 0.5rem 0.5rem;
  border: 0;
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
  font: inherit;
  gap: 0.5rem;
  text-align: left;
}

.session-row__button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.session-row:hover .session-row__button,
.session-row.is-selected .session-row__button {
  color: var(--foreground);
}

.session-row__checkbox {
  flex-shrink: 0;
  margin-top: 0.1rem;
}

.session-row__icon {
  display: grid;
  flex-shrink: 0;
  margin-top: 0.05rem;
  place-items: center;
  font-size: var(--app-text-sm);
}

.session-row__body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.15rem;
}

.session-row__title-line {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.35rem;
}

.session-row__title {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  color: var(--foreground);
  font-size: var(--app-text-xs);
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-row__flag {
  flex-shrink: 0;
  color: var(--success-text);
}

/* craft 的 titleTrailing：常驻时间，悬停时让位给「更多」按钮。 */
.session-row__time {
  flex-shrink: 0;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-variant-numeric: tabular-nums;
}

.session-row:hover .session-row__time,
.session-row:focus-within .session-row__time {
  visibility: hidden;
}

.session-row__preview {
  overflow: hidden;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-menu {
  position: absolute;
  top: 0.4rem;
  right: 0.4rem;
}

.session-menu > summary {
  list-style: none;
}

.session-menu > summary::-webkit-details-marker {
  display: none;
}

.session-row__action {
  display: grid;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-subtle);
  cursor: pointer;
  opacity: 0;
  place-items: center;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.session-row:hover .session-row__action,
.session-row:focus-within .session-row__action,
.session-menu[open] .session-row__action {
  opacity: 1;
}

.session-row__action:hover {
  background: var(--foreground-10);
  color: var(--foreground);
}

.session-menu__content {
  position: absolute;
  top: calc(100% + 0.3rem);
  right: 0;
  z-index: var(--z-dropdown);
  display: grid;
  width: 11.5rem;
  padding: 0.3rem;
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-medium);
}

.session-menu__content button {
  display: flex;
  width: 100%;
  min-height: var(--component-height-sm);
  align-items: center;
  padding: 0 0.55rem;
  border: 0;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-xs);
  gap: 0.55rem;
  text-align: left;
}

.session-menu__content button:hover,
.session-menu__content button:focus-visible {
  background: var(--foreground-5);
  outline: none;
}

.session-menu__content button.is-danger {
  color: var(--destructive-text);
}

.session-menu__separator {
  height: 1px;
  margin: 0.25rem;
  background: var(--border);
}

.empty-state {
  display: flex;
  height: 100%;
  flex: 1;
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
  .session-row,
  .session-row__action {
    transition: none;
  }
}
</style>
