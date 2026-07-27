<template>
  <div class="sidebar-management">
    <component :is="currentComponent"></component>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import SidebarTrash from './SidebarTrash.vue'
import SidebarTag from './SidebarTags.vue'
import SidebarFavorites from './SidebarFavorites.vue'

const props = defineProps<{
  currentView: string
}>()

const currentComponent = computed(() => {
  switch (props.currentView) {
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
</script>

<style scoped>
/* 不写 height: 100%：这个 class 与 SideBar 的 .management-area 落在同一个根元素上，
   撑满会把管理区顶到高度上限，垃圾箱只有三条时也占掉半屏。
   滚动同样交给 .management-area，这里再加一层 overflow 会出现双滚动条。 */
.sidebar-management {
  display: flex;
  min-height: 0;
  flex-direction: column;
}
</style>
