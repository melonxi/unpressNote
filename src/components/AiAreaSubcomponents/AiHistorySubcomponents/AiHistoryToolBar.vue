<template>
  <!--
    选择模式不再靠「同一排按钮偷偷换图标」来表达：那种做法既没告诉用户当前在
    什么模式，又让同一个位置在两种语义之间跳，最容易点错。这里直接把整条顶栏
    换成一条写明状态的操作条。
  -->
  <div class="ai-history-toolbar">
    <template v-if="docChatStore.isSelectionMode">
      <span class="toolbar-selection">已选 {{ selectedCount }} 项</span>
      <div class="button-group">
        <UiButton variant="ghost" @click="handleSelectAll">
          {{ isAllSelected ? '取消全选' : '全选' }}
        </UiButton>
        <UiButton variant="danger" :disabled="!selectedCount" @click="batchDeleteDocChats">
          删除
        </UiButton>
        <UiButton variant="ghost" @click="exitSelectionMode">取消</UiButton>
      </div>
    </template>

    <template v-else>
      <strong class="toolbar-title">会话</strong>
      <div class="button-group">
        <UiButton
          variant="ghost"
          icon-only
          aria-label="新建会话"
          title="新建会话"
          @click="createNewDocChat"
        >
          <template #icon><SquarePen /></template>
        </UiButton>
        <el-dropdown trigger="click" @command="handleCommand">
          <UiButton variant="ghost" icon-only aria-label="更多操作" title="更多操作">
            <template #icon><Ellipsis /></template>
          </UiButton>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="select" :disabled="!hasDocChats">选择会话…</el-dropdown-item>
              <el-dropdown-item command="selectAll" :disabled="!hasDocChats">全选会话</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Ellipsis, SquarePen } from 'lucide-vue-next'
import { computed } from 'vue'
import UiButton from '@/components/ui/UiButton.vue'
import { useDocChatStore } from '@/store/docChatStore'
import { confirm, toast } from '@/services/feedback'

const docChatStore = useDocChatStore()

const selectedCount = computed(() => docChatStore.selectedDocChats.length)
const hasDocChats = computed(() => docChatStore.docChats.length > 0)
const isAllSelected = computed(() => (
  hasDocChats.value && selectedCount.value === docChatStore.docChats.length
))

const createNewDocChat = async (): Promise<void> => {
  try {
    await docChatStore.createNewDocChat()
  } catch (error) {
    console.error('创建新聊天时出错:', error)
    toast.error('创建新聊天失败')
  }
}

const enterSelectionMode = (): void => {
  if (!docChatStore.isSelectionMode) docChatStore.toggleSelectionMode()
}

const exitSelectionMode = (): void => {
  docChatStore.setSelectedDocChats([])
  if (docChatStore.isSelectionMode) docChatStore.toggleSelectionMode()
}

const handleSelectAll = (): void => {
  docChatStore.setSelectedDocChats(
    isAllSelected.value ? [] : docChatStore.docChats.map(chat => chat.id),
  )
}

const handleCommand = (command: string): void => {
  enterSelectionMode()
  if (command === 'selectAll') {
    docChatStore.setSelectedDocChats(docChatStore.docChats.map(chat => chat.id))
  }
}

const batchDeleteDocChats = async (): Promise<void> => {
  const accepted = await confirm({
    title: '删除文档聊天记录',
    message: `确定要删除选中的 ${selectedCount.value} 个文档聊天记录吗？`,
    confirmText: '删除',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await docChatStore.batchDeleteDocChats(docChatStore.selectedDocChats)
    toast.success('选中的文档聊天记录已删除')
    exitSelectionMode()
  } catch (error) {
    console.error('Failed to delete doc chats:', error)
    toast.error('删除文档聊天记录失败')
  }
}
</script>

<style scoped>
.ai-history-toolbar {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.75rem;
  gap: 0.5rem;
}

/* 标题压成一行。原来上面还顶着一行 WORKSPACE，这个面板里没有别的工作区
   可切换，那行既不导航也不给信息。顶栏高度由 layoutStore 统一给，和笔记区
   共用，所以去掉它不会让列表变高，只是把这行噪声去掉。 */
.toolbar-title {
  min-width: 0;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 680;
}

.toolbar-selection {
  min-width: 0;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-weight: 550;
}

.button-group {
  display: flex;
  justify-content: flex-end;
  gap: 0.15rem;
}
</style>
