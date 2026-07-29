<template>
  <li
    class="note-tree-item"
    role="treeitem"
    :aria-expanded="hasChildren ? expanded : undefined"
    :aria-selected="currentNoteId === note.id"
  >
    <div
      class="note-tree-row"
      :class="{
        'is-current': currentNoteId === note.id,
        'is-selected': selectedNoteIds.includes(note.id),
        'is-dragging': dragging,
      }"
      :style="{ '--tree-depth': depth }"
      :draggable="!selectionMode"
      tabindex="0"
      @click="activate"
      @contextmenu.prevent="openMenu"
      @keydown.enter.self.prevent="activate"
      @keydown.space.self.prevent="activate"
      @dragstart="handleDragStart"
      @dragend="dragging = false"
      @dragover.prevent
      @drop.prevent="handleDrop"
    >
      <input
        v-if="selectionMode"
        class="note-tree-row__checkbox"
        type="checkbox"
        :checked="selectedNoteIds.includes(note.id)"
        :aria-label="`选择 ${note.title}`"
        @click.stop
        @change="$emit('toggle-selection', note)"
      >
      <button
        class="note-tree-row__disclosure"
        type="button"
        :aria-label="hasChildren ? (expanded ? '折叠子笔记' : '展开子笔记') : '打开笔记'"
        @click.stop="hasChildren ? $emit('toggle-expanded', note) : $emit('open', note)"
      >
        <component :is="rowIcon" />
      </button>

      <span class="note-tree-row__title" :title="note.title">{{ note.title }}</span>
      <Star v-if="note.is_favorite" class="note-tree-row__status is-favorite" />
      <LoaderCircle
        v-if="processingNoteIds.has(note.id)"
        class="note-tree-row__status is-loading"
        aria-label="正在加入知识库"
      />
      <AlertCircle
        v-else-if="knowledgeIndexStatus[note.id]?.phase === 'failed'"
        class="note-tree-row__status is-failed"
        :title="knowledgeIndexStatus[note.id]?.error || '知识索引同步失败'"
        aria-label="知识索引同步失败"
      />
      <!-- 已入库是个状态，不是一次成功事件：用中性小圆点表示，
           颜色留给同步中和失败。工具调用行用的是同一套。 -->
      <span
        v-else-if="note.is_in_knowledge_base"
        class="note-tree-row__status is-ready"
        role="img"
        aria-label="已加入知识库"
        title="已加入知识库"
      ></span>

      <!--
        行内不再挂「新建子笔记 / 更多」两个按钮：它们只在悬停时浮现，占着行尾
        的位置，还把入库标记往左推。改成右键唤出菜单（桌面端列表的通行做法），
        新建子笔记也并进这个菜单。
      -->
      <details
        v-if="!selectionMode"
        ref="menuRef"
        class="note-tree-menu"
        @click.stop
        @toggle="handleToggle"
      >
        <summary class="note-tree-menu__anchor" tabindex="-1" aria-hidden="true"></summary>
        <div class="note-tree-menu__content">
          <button type="button" @click="runCommand('addChild', $event)">
            <Plus />新建子笔记
          </button>
          <span class="note-tree-menu__separator" />
          <button type="button" @click="runCommand('renameNote', $event)">
            <FilePenLine />重命名
          </button>
          <button type="button" @click="runCommand('copyNote', $event)">
            <Copy />创建副本
          </button>
          <button type="button" @click="runCommand('moveNote', $event)">
            <FolderInput />移动到…
          </button>
          <button type="button" @click="runCommand(note.is_favorite ? 'unfavorite' : 'favorite', $event)">
            <Star />{{ note.is_favorite ? '取消收藏' : '添加收藏' }}
          </button>
          <button
            v-if="note.is_in_knowledge_base"
            type="button"
            @click="runCommand('updateKnowledgeBase', $event)"
          >
            <RefreshCcwDot />更新知识库
          </button>
          <button
            type="button"
            @click="runCommand(note.is_in_knowledge_base ? 'removeFromKnowledgeBase' : 'addToKnowledgeBase', $event)"
          >
            <Database v-if="note.is_in_knowledge_base" />
            <DatabaseZap v-else />
            {{ note.is_in_knowledge_base ? '移出知识库' : '加入知识库' }}
          </button>
          <button type="button" @click="runCommand('copyNoteId', $event)">
            <Link2 />复制笔记 ID
          </button>
          <span class="note-tree-menu__separator" />
          <button type="button" class="is-danger" @click="runCommand('moveToTrash', $event)">
            <Trash2 />移动到垃圾箱
          </button>
        </div>
      </details>
    </div>

    <ul v-if="hasChildren && expanded" class="note-tree-children" role="group">
      <SidebarNoteTreeItem
        v-for="child in note.children"
        :key="child.id"
        :note="child"
        :depth="depth + 1"
        :current-note-id="currentNoteId"
        :selected-note-ids="selectedNoteIds"
        :selection-mode="selectionMode"
        :expanded-note-ids="expandedNoteIds"
        :processing-note-ids="processingNoteIds"
        :knowledge-index-status="knowledgeIndexStatus"
        @open="$emit('open', $event)"
        @toggle-expanded="$emit('toggle-expanded', $event)"
        @toggle-selection="$emit('toggle-selection', $event)"
        @add-child="$emit('add-child', $event)"
        @command="(command, childNote) => $emit('command', command, childNote)"
        @drop-note="$emit('drop-note', $event)"
      />
    </ul>
  </li>
</template>

<script setup lang="ts">
import { AlertCircle, Copy, Database, DatabaseZap, FilePenLine, Folder, FolderInput, FolderOpen, Link2, LoaderCircle, Plus, RefreshCcwDot, Star, StickyNote, Trash2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import type { TreeNote } from '@/store/noteStore'
import type { KnowledgeIndexSyncStatus } from '@/services/knowledgeIndexSync/knowledgeIndexSyncCoordinator'
import { useDetailsMenu } from '@/composables/useDetailsMenu'

export type NoteTreeCommand =
  | 'addChild'
  | 'renameNote'
  | 'copyNote'
  | 'moveNote'
  | 'favorite'
  | 'unfavorite'
  | 'updateKnowledgeBase'
  | 'removeFromKnowledgeBase'
  | 'addToKnowledgeBase'
  | 'copyNoteId'
  | 'moveToTrash'

export interface NoteTreeDrop {
  draggedNoteId: string
  targetNote: TreeNote
  dropType: 'before' | 'after' | 'inner'
}

const props = defineProps<{
  note: TreeNote
  depth: number
  currentNoteId: string | null
  selectedNoteIds: string[]
  selectionMode: boolean
  expandedNoteIds: Record<string, boolean>
  processingNoteIds: Set<string>
  knowledgeIndexStatus: Record<string, KnowledgeIndexSyncStatus>
}>()

const emit = defineEmits<{
  open: [note: TreeNote]
  'toggle-expanded': [note: TreeNote]
  'toggle-selection': [note: TreeNote]
  'add-child': [note: TreeNote]
  command: [command: NoteTreeCommand, note: TreeNote]
  'drop-note': [drop: NoteTreeDrop]
}>()

const { handleToggle, closeFrom } = useDetailsMenu()

const menuRef = ref<HTMLDetailsElement | null>(null)
const dragging = ref(false)
const hasChildren = computed(() => Boolean(props.note.children?.length))
const expanded = computed(() => Boolean(props.expandedNoteIds[props.note.id]))
const rowIcon = computed(() => (
  hasChildren.value ? (expanded.value ? FolderOpen : Folder) : StickyNote
))

function activate(): void {
  if (props.selectionMode) emit('toggle-selection', props.note)
  else emit('open', props.note)
}

function handleDragStart(event: DragEvent): void {
  if (props.selectionMode || !event.dataTransfer) return
  dragging.value = true
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-unpressnote-note-id', props.note.id)
}

function handleDrop(event: DragEvent): void {
  const draggedNoteId = event.dataTransfer?.getData('application/x-unpressnote-note-id')
  if (!draggedNoteId || draggedNoteId === props.note.id) return
  const row = event.currentTarget as HTMLElement
  const rect = row.getBoundingClientRect()
  const relativeY = (event.clientY - rect.top) / rect.height
  const dropType = relativeY < 0.25 ? 'before' : relativeY > 0.75 ? 'after' : 'inner'
  emit('drop-note', { draggedNoteId, targetNote: props.note, dropType })
}

function runCommand(command: NoteTreeCommand, event: Event): void {
  closeFrom(event)
  if (command === 'addChild') {
    emit('add-child', props.note)
    return
  }
  emit('command', command, props.note)
}

/*
 * 右键唤出菜单。<details> 没有可见的触发器了，直接把 open 置真即可，
 * @toggle 照常触发，useDetailsMenu 的「只开一个 / 点外面关掉」仍然生效。
 */
function openMenu(): void {
  if (props.selectionMode) return
  const details = menuRef.value
  if (details) details.open = true
}
</script>

<style scoped>
.note-tree-item,
.note-tree-children {
  padding: 0;
  margin: 0;
  list-style: none;
}

.note-tree-row {
  position: relative;
  display: flex;
  align-items: center;
  min-height: var(--component-height);
  padding: 0.15rem 0.25rem 0.15rem calc(0.25rem + var(--tree-depth) * 0.75rem);
  border-radius: var(--radius-component);
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  cursor: pointer;
  gap: 0.25rem;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard),
    opacity var(--duration-fast) var(--ease-standard);
}

.note-tree-row:hover,
.note-tree-row:focus-visible,
.note-tree-row.is-current {
  background: var(--foreground-5);
  color: var(--foreground);
  outline: none;
}

.note-tree-row.is-current::before {
  position: absolute;
  top: 0.45rem;
  bottom: 0.45rem;
  left: 0;
  width: 0.16rem;
  border-radius: 999rem;
  background: var(--foreground);
  content: "";
}

.note-tree-row.is-selected {
  background: var(--foreground-10);
}

.note-tree-row.is-dragging {
  opacity: 0.45;
}

.note-tree-row__checkbox {
  width: 0.95rem;
  height: 0.95rem;
  margin: 0 0.2rem;
  accent-color: var(--foreground);
}

.note-tree-row__disclosure {
  display: inline-grid;
  width: 1.6rem;
  height: 1.6rem;
  padding: 0;
  flex: 0 0 auto;
  place-items: center;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.note-tree-row__disclosure:hover {
  background: var(--foreground-10);
  color: var(--foreground);
}

.note-tree-row__disclosure:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.note-tree-row__title {
  flex: 1;
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-tree-row__status {
  flex: 0 0 auto;
}

.note-tree-row__status.is-favorite {
  color: var(--info-text);
}

.note-tree-row__status.is-ready {
  width: 0.3rem;
  height: 0.3rem;
  border-radius: 50%;
  background: var(--foreground-30);
}

.note-tree-row__status.is-loading {
  color: var(--foreground-muted);
  animation: note-tree-spin 1s linear infinite;
}

.note-tree-row__status.is-failed {
  color: var(--danger-text);
}

.note-tree-menu {
  position: relative;
}

/* 菜单只由右键唤出，触发器不占行内空间；<details> 又必须有 summary，
   所以留一个零尺寸的锚点，菜单面板挂在它上面。 */
.note-tree-menu__anchor {
  width: 0;
  height: 0;
  list-style: none;
}

.note-tree-menu__anchor::-webkit-details-marker {
  display: none;
}

.note-tree-menu__content {
  position: absolute;
  top: calc(100% + 0.3rem);
  right: 0;
  z-index: var(--z-dropdown);
  display: grid;
  width: 12.5rem;
  padding: 0.3rem;
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-medium);
}

.note-tree-menu__content button {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: var(--component-height-sm);
  padding: 0 0.55rem;
  border: 0;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground);
  font: inherit;
  font-size: var(--app-text-xs);
  text-align: left;
  cursor: pointer;
  gap: 0.55rem;
}

.note-tree-menu__content button:hover,
.note-tree-menu__content button:focus-visible {
  background: var(--foreground-5);
  outline: none;
}

.note-tree-menu__content button.is-danger {
  color: var(--destructive-text);
}

.note-tree-menu__separator {
  height: 1px;
  margin: 0.25rem;
  background: var(--border);
}

@keyframes note-tree-spin {
  to { transform: rotate(1turn); }
}

@media (prefers-reduced-motion: reduce) {
  .note-tree-row,
  .note-tree-row__actions {
    transition: none;
  }

  .note-tree-row__status.is-loading {
    animation-duration: 1.8s;
  }
}
</style>
