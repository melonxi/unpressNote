<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">Last updated: {{ lastUpdatedTime }}</span>
    <span class="status-item vector-status">
      <el-icon v-if="isCurrentChatInVector" class="knowledge-base-icon">
        <CircleCheckFilled />
      </el-icon>
      {{ vectorStatusText }}
    </span>
    <el-select
      v-if="hasChatProfiles"
      v-model="currentProfileId"
      placeholder="选择配置文件"
      class="status-item profile-select"
      size="small"
    >
      <el-option
        v-for="profile in chatProfiles"
        :key="profile.id"
        :label="getProfileLabel(profile)"
        :value="profile.id"
      />
    </el-select>
    <span v-else class="status-item">没有可用的聊天配置文件</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useSettingsStore } from '@/store/settingsStore'
import { storeToRefs } from 'pinia'
import { CircleCheckFilled } from '@element-plus/icons-vue'

const docChatStore = useDocChatStore()
const { currentDocChat, isInVectorStore } = storeToRefs(docChatStore)

const settingsStore = useSettingsStore()
const { aiProfiles } = storeToRefs(settingsStore)

const isCurrentChatInVector = computed(() => {
  return currentDocChat.value && isInVectorStore.value(currentDocChat.value.id)
})

const vectorStatusText = computed(() => {
  return isCurrentChatInVector.value ? '已加入知识库' : '未加入知识库'
})

const lastUpdatedTime = computed(() => {
  if (!currentDocChat.value || !currentDocChat.value.updated_at) return 'Never'
  return new Date(currentDocChat.value.updated_at).toLocaleString()
})

const chatProfiles = computed(() => {
  return aiProfiles.value.filter(profile => 
    profile.status === 'enabled' && profile.type === 'chat'
  )
})

const currentProfileId = computed({
  get: () => settingsStore.currentProfileId,
  set: (id) => {
    const profile = chatProfiles.value.find(p => p.id === id)
    if (profile) {
      settingsStore.setCurrentProfile(id)
    } else {
      console.warn('Attempted to set a disabled or invalid profile')
    }
  }
})

const hasChatProfiles = computed(() => chatProfiles.value.length > 0)

function getProfileLabel(profile) {
  if (profile.interfaceType === 'ollama') {
    return profile.ollama.model
  }
  return profile.model
}
</script>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  gap: 16px;
}

.status-item {
  font-size: 12px;
  color: #666;
}

.profile-select {
  width: 150px;
}

.vector-status {
  display: flex;
  align-items: center;
  gap: 4px;
}

.knowledge-base-icon {
  color: #67C23A;
}
</style>