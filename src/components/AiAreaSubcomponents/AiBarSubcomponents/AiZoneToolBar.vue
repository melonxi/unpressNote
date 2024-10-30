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

      <el-tooltip content="新建文档聊天" placement="bottom">
        <el-button
          class="action-button"
          @click="createNewDocChat"
          :disabled="isGenerating"
          circle
        >
          <icon-add theme="outline" />
        </el-button>
      </el-tooltip>

      <el-select
        v-model="currentDocChatId"
        placeholder="选择聊天"
        class="chat-select"
      >
        <el-option
          v-for="chat in docChats"
          :key="chat.id"
          :label="chat.title"
          :value="chat.id"
        />
      </el-select>
    </div>

    <el-select
      v-if="hasChatProfiles"
      v-model="currentProfileId"
      placeholder="选择配置文件"
      class="profile-select"
    >
      <el-option class="profile-option"
        v-for="profile in chatProfiles"
        :key="profile.id"
        :label="getProfileLabel(profile)"
        :value="profile.id"
      />
    </el-select>
    <span v-else class="no-profiles">没有可用的聊天配置文件</span>
  </div>
</template>

<script setup>
import { inject, computed } from 'vue'
import { ExpandLeft, ExpandRight } from '@icon-park/vue-next'
import { Add as IconAdd } from '@icon-park/vue-next'
import { useSettingsStore } from '@/store/settingsStore'
import { useDocChatStore } from '@/store/docChatStore'
import { storeToRefs } from 'pinia'
import { ElMessage } from 'element-plus'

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

const docChatStore = useDocChatStore()
const { docChats } = storeToRefs(docChatStore)

const currentDocChatId = computed({
  get: () => docChatStore.currentDocChatId,
  set: (id) => docChatStore.setCurrentDocChat(id)
})

const isGenerating = computed(() => docChatStore.isGenerating)

const createNewDocChat = async () => {
  try {
    const newDocChat = await docChatStore.createNewDocChat()
    ElMessage.success('新的聊天已创建')
    return newDocChat
  } catch (error) {
    console.error('创建新聊天时出错:', error)
    ElMessage.error('创建新聊天失败')
    throw error
  }
}

function getProfileLabel(profile) {
  if (profile.interfaceType === 'ollama') {
    return profile.ollama.model
  }
  return profile.model
}
</script>

<style scoped>
.ai-zone-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 16px;
  width: 100%;
}

.toolbar-content {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
}

.chat-select {
  min-width: 200px;
  max-width: 400px;
}

.profile-select {
  min-width: 200px;
  max-width: 400px;
}

.no-profiles {
  margin-left: auto;
}

/* ... 其他现有样式 ... */
</style>
