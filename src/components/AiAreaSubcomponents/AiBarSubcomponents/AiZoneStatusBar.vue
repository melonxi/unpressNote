<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">
      <save-icon theme="outline" />
      {{ lastUpdatedTime }}
    </span>
    <el-tooltip
      :content="vectorStatusText"
      placement="top"
      effect="dark"
      :show-arrow="false"
    >
      <span class="status-item vector-status">
        <el-icon :class="{ 'knowledge-base-icon': isCurrentChatInVector, 'knowledge-base-icon-disabled': !isCurrentChatInVector }">
          <CircleCheckFilled />
        </el-icon>
      </span>
    </el-tooltip>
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

<script setup lang="ts">
import { computed } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useSettingsStore, type AiProfile } from '@/store/settingsStore'
import { storeToRefs } from 'pinia'
import { CircleCheckFilled } from '@element-plus/icons-vue'
import { Save as SaveIcon } from '@icon-park/vue-next'

const docChatStore = useDocChatStore()
const { currentDocChat, isInVectorStore } = storeToRefs(docChatStore)

const settingsStore = useSettingsStore()
const { aiProfiles } = storeToRefs(settingsStore)

const isCurrentChatInVector = computed((): boolean => {
  return Boolean(currentDocChat.value && isInVectorStore.value(currentDocChat.value.id))
})

const vectorStatusText = computed(() => {
  return isCurrentChatInVector.value ? '已加入知识库' : '未加入知识库'
})

const lastUpdatedTime = computed(() => {
  if (!currentDocChat.value || !currentDocChat.value.updated_at) return 'N/A'
  const date = new Date(currentDocChat.value.updated_at)
  return date.toLocaleString('default', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).replace(/\//g, '.')
})

const chatProfiles = computed(() => {
  return aiProfiles.value.filter(profile => 
    profile.status === 'enabled' && profile.type === 'chat'
  )
})

const currentProfileId = computed({
  get: () => settingsStore.currentChatProfileId,
  set: (id: string | null) => {
    if (!id) return
    const profile = chatProfiles.value.find(p => p.id === id)
    if (profile) {
      settingsStore.setCurrentChatProfile(id)
    } else {
      console.warn('Attempted to set a disabled or invalid profile')
    }
  }
})

const hasChatProfiles = computed(() => chatProfiles.value.length > 0)

function getProfileLabel(profile: AiProfile): string {
  switch (profile.interfaceType) {
    case 'openaiCompatible':
      return profile.openaiCompatible?.model || '未设置'
    case 'anthropic':
      return profile.anthropic?.model || '未设置'
    case 'huggingface':
      return profile.huggingface.model
    default:
      return profile.id
  }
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
}

.knowledge-base-icon {
  color: #67C23A;
}

.knowledge-base-icon-disabled {
  color: var(--el-color-info-light-5);
}
</style>
