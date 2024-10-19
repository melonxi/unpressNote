<template>
  <div class="card related-chats-section">
    <h3>Related Chats</h3>
    <el-button @click="findSimilarChats" size="small">Find Similar Chats</el-button>
    <ul v-if="relatedChats.length > 0" class="related-chats-list">
      <li v-for="chat in relatedChats" :key="chat.id" @click="showChatInfo(chat)">
        {{ chat.title }}
      </li>
    </ul>
    <p v-else class="no-chats-message">No related chats</p>

    <el-dialog
      v-model="dialogVisible"
      :title="selectedChat ? selectedChat.title : 'Chat Info'"
      width="50%"
    >
      <div v-if="selectedChat">
        <p><strong>ID:</strong> {{ selectedChat.id }}</p>
        <p><strong>Created:</strong> {{ new Date(selectedChat.timestamp).toLocaleString() }}</p>
        <h4>Content:</h4>
        <p>{{ selectedChat.content }}</p>
      </div>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="dialogVisible = false">Close</el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { ElDialog, ElButton } from 'element-plus'

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const noteOverviewStore = useNoteOverviewStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const relatedChats = ref([])
const dialogVisible = ref(false)
const selectedChat = ref(null)

const fetchRelatedChats = async () => {
  if (currentNoteId.value) {
    relatedChats.value = await docChatStore.getAssociatedChats(currentNoteId.value)
  } else {
    relatedChats.value = []
  }
}

onMounted(fetchRelatedChats)
watch(currentNoteId, fetchRelatedChats)

const showChatInfo = (chat) => {
  selectedChat.value = chat
  dialogVisible.value = true
}

const getLastMessage = (chat) => {
  // 由于我们现在有 content 字段，我们可以直接使用它
  return chat.content ? chat.content.substring(0, 100) + (chat.content.length > 100 ? '...' : '') : 'No content available'
}

const findSimilarChats = async () => {
  if (currentNoteId.value) {
    const summary = await noteOverviewStore.getSummary(currentNoteId.value)
    if (summary) {
      const similarChats = await window.electronAPI.searchSimilarChats(summary, 5)
      
      // 对搜索结果进行处理和去重
      const processedChats = similarChats.reduce((acc, chat) => {
        if (!acc.some(c => c.id === chat.metadata.chatId)) {
          acc.push({
            id: chat.metadata.chatId,
            title: chat.pageContent.substring(0, 50) + (chat.pageContent.length > 50 ? '...' : ''),
            content: chat.pageContent,
            // 由于没有实际的timestamp，我们使用当前时间作为占位符
            timestamp: new Date().toISOString(),
            messages: [] // 保持为空数组，因为我们没有实际的消息数据
          })
        }
        return acc
      }, [])

      relatedChats.value = processedChats
    } else {
      console.log('No summary available for this note')
    }
  }
}
</script>

<style scoped>
.card {
  background-color: var(--background-color);
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.24);
  padding: 16px;
  transition: all 0.3s cubic-bezier(.25,.8,.25,1);
}

.card:hover {
  box-shadow: 0 14px 28px rgba(0,0,0,0.25), 0 10px 10px rgba(0,0,0,0.22);
}

.card h3 {
  margin-top: 0;
  margin-bottom: 12px;
  font-size: 1.2em;
  color: var(--text-primary);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.related-chats-list {
  list-style-type: none;
  padding: 0;
  margin: 0;
}

.related-chats-list li {
  padding: 8px 0;
  border-bottom: 1px solid var(--border-color);
  cursor: pointer;
  transition: background-color 0.3s ease;
}

.related-chats-list li:last-child {
  border-bottom: none;
}

.related-chats-list li:hover {
  background-color: var(--background-light);
}

.no-chats-message {
  color: var(--text-secondary);
  font-style: italic;
}

.el-button {
  margin-bottom: 10px;
}
</style>
