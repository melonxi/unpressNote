<template>
  <div class="ai-doc-chat">
    <div class="chat-list">
      <h3>Chat History</h3>
      <ul>
        <li v-for="chat in docChats" :key="chat.id" @click="selectChat(chat.id)" :class="{ active: chat.id === currentDocChatId }">
          {{ chat.title }}
        </li>
      </ul>
      <el-button @click="createNewChat">New Chat</el-button>
    </div>
    <div class="chat-window" v-if="currentDocChat">
      <div class="messages">
        <div v-for="(message, index) in currentDocChat.messages" :key="index" :class="message.role">
          <Text :text="message.content" />
        </div>
      </div>
      <div class="input-area">
        <el-input
          v-model="userInput"
          type="textarea"
          :rows="3"
          placeholder="Type your message here..."
          @keyup.enter.ctrl="sendMessage"
        ></el-input>
        <el-button @click="sendMessage" :loading="isGenerating">Send</el-button>
        <el-button v-if="isGenerating" @click="stopGeneration">Stop</el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useDocChatStore } from '../store/docChatStore'
import { useNoteStore } from '../store/noteStore'
import { storeToRefs } from 'pinia'
import Text from './AiZoneSubcomponents/Text.vue'
import { ElMessage } from 'element-plus'

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()

const { docChats, currentDocChatId, currentDocChat, isGenerating } = storeToRefs(docChatStore)
const { currentNoteId } = storeToRefs(noteStore)

const userInput = ref('')

onMounted(async () => {
  await docChatStore.initializeDocChats()
})

watch(currentNoteId, async (newNoteId) => {
  if (newNoteId) {
    const relevantChats = docChats.value.filter(chat => chat.noteId === newNoteId)
    if (relevantChats.length > 0) {
      docChatStore.setCurrentDocChat(relevantChats[0].id)
    } else {
      await createNewChat()
    }
  }
})

const selectChat = (chatId) => {
  docChatStore.setCurrentDocChat(chatId)
}

const createNewChat = async () => {
  if (currentNoteId.value) {
    await docChatStore.createNewDocChat(currentNoteId.value)
  } else {
    ElMessage.warning('Please select a note first')
  }
}

const sendMessage = async () => {
  if (!userInput.value.trim()) return

  try {
    await docChatStore.sendMessage(userInput.value)
    userInput.value = ''
  } catch (error) {
    console.error('Error sending message:', error)
    ElMessage.error('Failed to send message')
  }
}

const stopGeneration = () => {
  docChatStore.stopGeneration()
}
</script>

<style scoped>
.ai-doc-chat {
  display: flex;
  height: 100%;
}

.chat-list {
  width: 250px;
  border-right: 1px solid #ddd;
  padding: 10px;
}

.chat-list ul {
  list-style-type: none;
  padding: 0;
}

.chat-list li {
  cursor: pointer;
  padding: 5px;
  margin-bottom: 5px;
}

.chat-list li.active {
  background-color: #e6f7ff;
}

.chat-window {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 10px;
}

.messages {
  flex: 1;
  overflow-y: auto;
  margin-bottom: 10px;
}

.message {
  margin-bottom: 10px;
}

.user {
  text-align: right;
}

.assistant {
  text-align: left;
}

.input-area {
  display: flex;
  align-items: flex-end;
}

.input-area .el-input {
  flex: 1;
  margin-right: 10px;
}
</style>

