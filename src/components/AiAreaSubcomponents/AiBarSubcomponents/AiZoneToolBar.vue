<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="toolbar-content">
      <el-button
        class="history-toggle"
        @click="toggleAiHistory"
        :class="{ 'is-active': showAiHistory }"
        circle
        :aria-label="showAiHistory ? '收起会话列表' : '展开会话列表'"
      >
        <PanelLeftClose v-if="showAiHistory"/>
        <PanelLeftOpen v-else/>
      </el-button>

      <div class="session-heading">
        <span class="session-kicker">AGENT SESSION</span>
        <el-select
          v-model="currentDocChatId"
          placeholder="新会话"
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

      <el-button
        class="new-chat-button"
        @click="createNewDocChat"
        :disabled="isGenerating"
      >
        <Plus />
        <span>新会话</span>
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-vue-next'
import { inject, computed, type Ref } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { storeToRefs } from 'pinia'
import { toast } from '@/services/feedback'
import { useLayoutStore } from '@/store'

const layoutStore = useLayoutStore()
const { showAiHistory } = storeToRefs(layoutStore)
const toggleAiHistory = layoutStore.toggleAiHistory


const docChatStore = useDocChatStore()
const { docChats } = storeToRefs(docChatStore)

const currentDocChatId = computed({
  get: () => docChatStore.currentDocChatId,
  set: (id: string | null) => docChatStore.setCurrentDocChat(id)
})

const isGenerating = computed(() => docChatStore.isGenerating)

const createNewDocChat = async () => {
  try {
    const newDocChat = await docChatStore.createNewDocChat()
    return newDocChat
  } catch (error) {
    console.error('创建新聊天时出错:', error)
    toast.error('创建新聊天失败')
    throw error
  }
}
</script>

<style scoped>
.ai-zone-toolbar {
  display: flex;
  align-items: center;
  padding: 0 0.75rem;
  width: 100%;
  height: 100%;
}

.toolbar-content {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex: 1;
}

.history-toggle {
  flex: 0 0 auto;
  border-color: transparent;
  background: var(--foreground-3);
}

.history-toggle.is-active {
  background: var(--foreground-10);
}

.session-heading {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 0;
}

.session-kicker {
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 700;
  letter-spacing: 0.1em;
  line-height: 1;
}

.chat-select {
  width: min(100%, 30rem);
  min-width: 0;
}

.chat-select :deep(.el-select__wrapper) {
  min-height: 1.6rem;
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}

.chat-select :deep(.el-select__selected-item),
.chat-select :deep(.el-select__placeholder) {
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 650;
}

.new-chat-button {
  flex: 0 0 auto;
  gap: 0.35rem;
  border-color: var(--foreground-10);
  background: var(--background);
  color: var(--foreground);
  font-weight: 600;
}

.new-chat-button:hover {
  border-color: var(--foreground-20);
  background: var(--foreground-3);
  color: var(--foreground);
}

@media (max-width: 760px) {
  .new-chat-button span {
    display: none;
  }
}
</style>
