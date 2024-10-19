<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="toolbar-content">
      <el-tooltip :content="showAiHistory ? '隐藏聊天历史' : '显示聊天历史'" placement="bottom">
        <el-button 
          @click="toggleAiHistory" 
          :class="{ 'is-active': showAiHistory }"
          circle
        >
          <expand-left v-if="showAiHistory" theme="outline" size="18" :strokeWidth="3"/>
          <expand-right v-else theme="outline" size="18" :strokeWidth="3"/>
        </el-button>
      </el-tooltip>
      
      <el-select
        v-if="hasChatProfiles"
        v-model="currentProfileId"
        placeholder="选择配置文件"
        class="profile-select"
      >
        <el-option
          v-for="profile in chatProfiles"
          :key="profile.id"
          :label="getProfileLabel(profile)"
          :value="profile.id"
        />
      </el-select>
      <span v-else class="no-profiles">没有可用的聊天配置文件</span>
    </div>
  </div>
</template>

<script setup>
import { inject, computed } from 'vue'
import { ExpandLeft, ExpandRight } from '@icon-park/vue-next'
import { useSettingsStore } from '@/store/settingsStore'
import { storeToRefs } from 'pinia'

const showAiHistory = inject('showAiHistory')
const toggleAiHistory = inject('toggleAiHistory')

const settingsStore = useSettingsStore()
const { aiProfiles } = storeToRefs(settingsStore)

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
.toolbar-content {
  display: flex;
  align-items: center;
  gap: 16px; /* 调整按钮和选择框之间的间距 */
}

.profile-select {
  flex-grow: 1;
}

.no-profiles {
  flex-grow: 1;
  text-align: center;
}

/* ... 其他现有样式 ... */
</style>
