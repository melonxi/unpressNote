<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="toolbar-content">
      <el-button 
        @click="toggleAiHistory" 
        :class="{ 'is-active': showAiHistory }"
        circle
      >
        <expand-left v-if="showAiHistory" theme="outline" size="18" :strokeWidth="3"/>
        <expand-right v-else theme="outline" size="18" :strokeWidth="3"/>
      </el-button>

      <el-select
        v-model="currentDocChatId"
        placeholder="选择聊天"
        class="chat-select"
      >
        <template #prefix>
          <el-button
            class="new-chat-button"
            @click.stop="createNewDocChat"
            :disabled="isGenerating"
            link
          >
            <icon-add theme="outline" />
          </el-button>
        </template>
        <el-option
          v-for="chat in docChats"
          :key="chat.id"
          :label="chat.title"
          :value="chat.id"
        />
      </el-select>
    </div>
  </div>
</template>

<script setup lang="ts">
import { inject, computed, type Ref } from 'vue'
import { ExpandLeft, ExpandRight } from '@icon-park/vue-next'
import { Add as IconAdd } from '@icon-park/vue-next'
import { useDocChatStore } from '@/store/docChatStore'
import { storeToRefs } from 'pinia'
import { ElMessage } from 'element-plus'

const showAiHistory = inject<Ref<boolean>>('showAiHistory', computed(() => false))
const toggleAiHistory = inject<() => void>('toggleAiHistory', () => {})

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
    ElMessage.error('创建新聊天失败')
    throw error
  }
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
  min-width: 0px;
  max-width: 400px;
}

.new-chat-button {
  padding: 0 8px;
}

:deep(.el-select .el-input__prefix) {
  left: 5px;
}

:deep(.el-select .el-input__wrapper) {
  padding-left: 30px;
}

/* ... 其他现有样式 ... */
</style>
