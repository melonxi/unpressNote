<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="left-group">
      <el-select
        v-if="hasEnabledProfiles"
        v-model="currentProfileId"
        placeholder="选择配置文件"
      >
        <el-option
          v-for="profile in enabledProfiles"
          :key="profile.id"
          :label="`${profile.provider} - ${profile.model}`"
          :value="profile.id"
        />
      </el-select>
      <span v-else>没有可用的配置文件</span>
    </div>
    <div class="right-group">
      <el-tooltip :content="showAiHistory ? '隐藏聊天历史' : '显示聊天历史'" placement="bottom">
        <el-button 
          @click="toggleAiHistory" 
          :icon="showAiHistory ? Fold : Expand" 
          :class="{ 'is-active': showAiHistory }"
          circle
        ></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { inject, computed } from 'vue'
import { Fold, Expand } from '@element-plus/icons-vue'
import { useSettingsStore } from '@/store/settingsStore'
import { storeToRefs } from 'pinia'

const showAiHistory = inject('showAiHistory')
const toggleAiHistory = inject('toggleAiHistory')

const settingsStore = useSettingsStore()
const { enabledProfiles } = storeToRefs(settingsStore)

const currentProfileId = computed({
  get: () => settingsStore.currentProfileId,
  set: (id) => {
    const profile = enabledProfiles.value.find(p => p.id === id)
    if (profile && profile.status === 'enabled') {
      settingsStore.setCurrentProfile(id)
    } else {
      console.warn('Attempted to set a disabled or invalid profile')
    }
  }
})

const hasEnabledProfiles = computed(() => enabledProfiles.value.length > 0)
</script>

<style scoped>
.ai-zone-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 10px;
}

.left-group,
.right-group {
  display: flex;
  align-items: center;
}

.left-group {
  flex-grow: 1;
  margin-right: 10px;
}
</style>