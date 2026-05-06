<template>
  <div class="sidebar-management">
    <component :is="currentComponent"></component>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import SidebarTrash from './SidebarTrash.vue'
import SidebarTag from './SidebarTags.vue'
import SidebarFavorites from './SidebarFavorites.vue'

const props = defineProps({
  currentView: {
    type: String,
    required: true
  }
})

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
.sidebar-management {
  height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
</style>
