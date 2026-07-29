<template>
  <!--
    侧栏头部原来是两排：上排「导入 / 管理」两个图标，下排「对号 / 搜索框 /
    新建」。两排都没有标题，也看不出层级；那个对号是「进入多选」，含义纯靠猜；
    田字格进「管理模式」后整排图标被换掉，同样没有一个字说明你在哪。

    现在压成一排：标题 + 新建 + 更多。多选、导入、管理视图全部收进「更多」，
    菜单项写中文全称。管理模式下这一排换成写明视图名的返回条。
  -->
  <div class="sidebar-toolbar-root">
    <div class="sidebar-toolbar">
      <template v-if="isManagementMode">
        <strong class="toolbar-title">{{ managementViewLabel }}</strong>
        <UiButton variant="ghost" @click="toggleManagement">返回笔记</UiButton>
      </template>

      <template v-else>
        <strong class="toolbar-title">笔记</strong>
        <div class="button-group">
          <UiButton
            icon-only
            variant="ghost"
            title="新建根笔记"
            aria-label="新建根笔记"
            @click="createRootNote"
          >
            <template #icon><FilePlus /></template>
          </UiButton>
          <el-dropdown trigger="click" @command="handleCommand">
            <UiButton icon-only variant="ghost" title="更多操作" aria-label="更多操作">
              <template #icon><Ellipsis /></template>
            </UiButton>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="select">选择多个笔记…</el-dropdown-item>
                <el-dropdown-item command="import" divided>导入笔记…</el-dropdown-item>
                <el-dropdown-item command="trash" divided>垃圾箱</el-dropdown-item>
                <el-dropdown-item command="favorites">收藏夹</el-dropdown-item>
                <el-dropdown-item command="tags">标签</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </template>
    </div>
    <ImportView ref="importView" />
  </div>
</template>

<script setup lang="ts">
import { Ellipsis, FilePlus } from 'lucide-vue-next'
import { computed, ref, type ComponentPublicInstance } from 'vue'
import ImportView from '@/components/ImportSubcomponents/ImportView.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { useNoteStore } from '@/store'
import { toast } from '@/services/feedback'

const props = defineProps<{
  isManagementMode: boolean
  currentManagementView: string
}>()

const emit = defineEmits<{
  'toggle-management': []
  'change-management-view': [view: string]
}>()

const noteStore = useNoteStore()

const MANAGEMENT_VIEW_LABELS: Record<string, string> = {
  trash: '垃圾箱',
  favorites: '收藏夹',
  tags: '标签',
}

const managementViewLabel = computed(() => (
  MANAGEMENT_VIEW_LABELS[props.currentManagementView] || '管理'
))

const toggleManagement = (): void => {
  emit('toggle-management')
}

const importView = ref<(ComponentPublicInstance & { showDialog: () => void }) | null>(null)

const createRootNote = async (): Promise<void> => {
  try {
    const noteId = await noteStore.createNote('0', '未命名笔记')
    noteStore.openNoteById(noteId)
  } catch (error) {
    console.error('新建笔记失败:', error)
    toast.error('新建笔记失败')
  }
}

const handleCommand = (command: string): void => {
  if (command === 'select') {
    if (!noteStore.isSelectionMode) noteStore.toggleSelectionMode()
    return
  }
  if (command === 'import') {
    importView.value?.showDialog()
    return
  }
  emit('change-management-view', command)
}
</script>

<style scoped>
/* 组件根节点是 el-header 的 flex 子项，不给宽度就会被压成内容宽度，
   里面的 space-between 也就无从分配 —— 按钮会紧贴标题而不是靠右。 */
.sidebar-toolbar-root {
  width: 100%;
}

.sidebar-toolbar {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.75rem;
  gap: 0.5rem;
}

.toolbar-title {
  min-width: 0;
  overflow: hidden;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 680;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.button-group {
  display: flex;
  justify-content: flex-end;
  gap: 0.15rem;
}
</style>
