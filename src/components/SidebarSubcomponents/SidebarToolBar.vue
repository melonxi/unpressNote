<template>
  <div>
    <div class="sidebar-toolbar">
      <div class="button-group">
        <template v-if="!isManagementMode">
          <UiButton
            icon-only
            variant="ghost"
            title="导入笔记"
            aria-label="导入笔记"
            @click="showImportDialog"
          >
            <template #icon>
              <Import />
            </template>
          </UiButton>
          <UiButton
            icon-only
            variant="ghost"
            title="管理笔记"
            aria-label="管理笔记"
            @click="toggleManagement"
          >
            <template #icon>
              <LayoutGrid />
            </template>
          </UiButton>
          <!-- 设置入口已上移到 rail 底部（布局 v0.2 §4：全局项归 rail，
               笔记项留在第二栏头部）。此处保留导入与管理，二者都只作用于笔记。 -->
        </template>
        <template v-else>
          <UiButton
            icon-only
            :variant="currentManagementView === 'trash' ? 'secondary' : 'ghost'"
            title="垃圾箱"
            aria-label="垃圾箱"
            @click="changeManagementView('trash')"
          >
            <template #icon>
              <Trash2 />
            </template>
          </UiButton>
          <UiButton
            icon-only
            :variant="currentManagementView === 'favorites' ? 'secondary' : 'ghost'"
            title="收藏夹"
            aria-label="收藏夹"
            @click="changeManagementView('favorites')"
          >
            <template #icon>
              <FolderHeart />
            </template>
          </UiButton>
          <UiButton
            icon-only
            :variant="currentManagementView === 'tags' ? 'secondary' : 'ghost'"
            title="标签"
            aria-label="标签"
            @click="changeManagementView('tags')"
          >
            <template #icon>
              <Tag />
            </template>
          </UiButton>
          <UiButton
            icon-only
            variant="ghost"
            title="关闭管理"
            aria-label="关闭管理"
            @click="toggleManagement"
          >
            <template #icon>
              <X />
            </template>
          </UiButton>
        </template>
      </div>
    </div>
    <ImportView ref="importView" />
  </div>
</template>

<script setup lang="ts">
import { FolderHeart, Import, LayoutGrid, Tag, Trash2, X } from 'lucide-vue-next'
import { ref, type ComponentPublicInstance } from 'vue'
import ImportView from '@/components/ImportSubcomponents/ImportView.vue'
import UiButton from '@/components/ui/UiButton.vue'

defineProps<{
  isManagementMode: boolean
  currentManagementView: string
}>()

const emit = defineEmits<{
  'toggle-management': []
  'change-management-view': [view: string]
}>()


const toggleManagement = (): void => {
  emit('toggle-management')
}

const importView = ref<(ComponentPublicInstance & { showDialog: () => void }) | null>(null)

const showImportDialog = (): void => {
  importView.value?.showDialog()
}

const changeManagementView = (view: string): void => {
  emit('change-management-view', view)
}
</script>

<style scoped>
.sidebar-toolbar {
  padding: 0 16px;
  height: 100%;
  width: 100%;
  display: flex;
  align-items: center;
}

.button-group {
  display: flex;
  justify-content: space-evenly;
  width: 100%;
}
</style>
