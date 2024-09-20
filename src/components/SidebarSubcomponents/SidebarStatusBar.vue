<template>
  <div class="sidebar-status-bar">
    <span>Total Notes: {{ totalNotes }}</span>
    <span>Last Sync: {{ lastSync }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useNoteStore } from '../../store'
import { useSyncStore } from '../../store/sync'

const noteStore = useNoteStore()
const syncStore = useSyncStore()

const totalNotes = computed(() => noteStore.notes.length)
const lastSync = computed(() => syncStore.lastSyncTime || 'Never')
</script>

<style scoped>
.sidebar-status-bar {
  padding: 10px;
  background-color: #f5f7fa;
  border-top: 1px solid #e6e6e6;
  font-size: 12px;
  display: flex;
  justify-content: space-between;
}
</style>