<template>
  <div class="sidebar-management">
    <div class="management-buttons">
      <el-button-group>
        <el-tooltip content="垃圾箱" placement="top">
          <el-button 
            class="is-circle"
            :class="{ 'is-active': currentView === 'trash' }"
            @click="handleManagementCommand('trash')"
            :icon="Delete"
          ></el-button>
        </el-tooltip>
        <el-tooltip content="收藏夹" placement="top">
          <el-button 
            class="is-circle"
            :class="{ 'is-active': currentView === 'favorites' }"
            @click="handleManagementCommand('favorites')"
            :icon="Star"
          ></el-button>
        </el-tooltip>
        <el-tooltip content="标签" placement="top">
          <el-button 
            class="is-circle"
            :class="{ 'is-active': currentView === 'tags' }"
            @click="handleManagementCommand('tags')"
            :icon="Collection"
          ></el-button>
        </el-tooltip>
      </el-button-group>
    </div>
    <component :is="currentComponent"></component>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { Delete, Collection, Star } from '@element-plus/icons-vue'
import SidebarTrash from './SidebarTrash.vue'
import SidebarTag from './SidebarTags.vue'
import SidebarFavorites from './SidebarFavorites.vue'

const props = defineProps({
  initialView: {
    type: String,
    default: 'trash'
  }
})

const emit = defineEmits(['change-management-view'])

const currentView = ref(props.initialView)

const currentComponent = computed(() => {
  switch (currentView.value) {
    case 'trash':
      return SidebarTrash
    case 'tags':
      return SidebarTag
    case 'favorites':
      return SidebarFavorites
    default:
      return null
  }
})

const handleManagementCommand = (command) => {
  currentView.value = command
  emit('change-management-view', command)
}

// Watch for changes in the initialView prop
watch(() => props.initialView, (newValue) => {
  currentView.value = newValue
})
</script>

<style scoped>
.sidebar-management {
  height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.management-buttons {
  margin-bottom: 8px;
}

.management-buttons .el-button-group {
  display: flex;
  justify-content: space-around;
  width: 100%;
}

/* Remove this block of code */
/* .management-buttons .el-button {
  flex: 1;
  min-width: 32px;
  min-height: 32px;
} */

/* Add this new style */
:deep(.management-buttons .el-button) {
  flex: 1;
}

/* Remove this comment */
/* 移除本地的悬停和激活状态样式，使用 App.vue 中的全局样式 */
</style>
