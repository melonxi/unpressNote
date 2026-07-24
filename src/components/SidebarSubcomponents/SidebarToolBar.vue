<template>
  <div>
    <div class="sidebar-toolbar">
      <div class="button-group">
        <template v-if="!isManagementMode">
          <el-tooltip content="导入" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="showImportDialog" circle>
              <AfferentThree theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="管理" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="toggleManagement" circle>
              <AllApplication theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="设置" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="openSettings" circle>
              <Setting theme="outline" />
            </el-button>
          </el-tooltip>
        </template>
        <template v-else>
          <el-tooltip content="垃圾箱" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="changeManagementView('trash')" circle :class="{ 'is-active': currentManagementView === 'trash' }">
              <Delete theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="收藏夹" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="changeManagementView('favorites')" circle :class="{ 'is-active': currentManagementView === 'favorites' }">
              <FolderFocus theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="标签" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="changeManagementView('tags')" circle :class="{ 'is-active': currentManagementView === 'tags' }">
              <TagOne theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="关闭管理" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="toggleManagement" circle>
              <Close theme="outline" />
            </el-button>
          </el-tooltip>
        </template>
      </div>
    </div>
    <ImportView ref="importView" />
  </div>
</template>

<script setup lang="ts">
import { ref, inject, type ComponentPublicInstance } from 'vue'
import { AfferentThree, AllApplication, Setting, Delete, FolderFocus, TagOne, Close } from '@icon-park/vue-next'
import ImportView from '@/components/ImportSubcomponents/ImportView.vue'

defineProps<{
  isManagementMode: boolean
  currentManagementView: string
}>()

const emit = defineEmits<{
  'toggle-management': []
  'change-management-view': [view: string]
}>()

const openGlobalSettings = inject<() => void>('openGlobalSettings', () => {})

const openSettings = (): void => {
  openGlobalSettings()
}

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

.button-group :deep(.el-button.is-active) {
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}
</style>
