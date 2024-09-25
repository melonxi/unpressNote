import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import Dexie from 'dexie'
import { ElMessage } from 'element-plus'
import OpenAI from "openai"
import { useSettingsStore } from './settingsStore'

const db = new Dexie('AIChatDB')
db.version(1).stores({
  chats: '++id, title, messages, timestamp, lastSummarizedMessageCount',
})

export const useAIStore = defineStore('ai', () => {
  const chats = ref([])
  const currentChatId = ref(null)
  const currentChat = ref(null)

  const isInitialized = ref(false)

  async function initializeChats() {
    if (!isInitialized.value) {
      try {
        const storedChats = await db.chats.toArray()
        chats.value = storedChats
        isInitialized.value = true
        if (storedChats.length > 0) {
          setCurrentChat(storedChats[0].id)
        }
      } catch (error) {
        console.error('Failed to initialize chats:', error)
        ElMessage.error('Failed to load chat history')
      }
    }
  }

  // 添加这个新函数作为 initializeChats 的别名
  async function initializeAIChatHistory() {
    return initializeChats()
  }

  async function createNewChat() {
    const newChat = {
      id: Date.now(),
      title: 'New Chat',
      messages: [],
      timestamp: new Date().toISOString(),
    }
    chats.value.unshift(newChat)  // 添加到数组开头
    await saveChat(newChat)
    setCurrentChat(newChat.id)
  }

  function setCurrentChat(chatId) {
    if (currentChatId.value && currentChatId.value !== chatId) {
      summarizeAndUpdateChat(currentChatId.value)
    }
    currentChatId.value = chatId
    currentChat.value = chats.value.find(chat => chat.id === chatId) || null
  }

  async function saveChat(chat) {
    try {
      const clonedChat = JSON.parse(JSON.stringify(chat))
      // 如果 lastSummarizedMessageCount 不存在，初始化为 0
      if (clonedChat.lastSummarizedMessageCount === undefined) {
        clonedChat.lastSummarizedMessageCount = 0
      }
      await db.chats.put(clonedChat)
    } catch (error) {
      console.error('保存聊天失败:', error)
      ElMessage.error('保存聊天失败')
    }
  }

  async function addMessageToCurrentChat(message) {
    if (currentChat.value) {
      const updatedChat = JSON.parse(JSON.stringify(currentChat.value))
      updatedChat.messages.push(message)
      updatedChat.timestamp = new Date().toISOString()
      await saveChat(updatedChat)
      // 用保存的聊天更新 currentChat.value
      currentChat.value = updatedChat
      // 更新 chats 数组中的聊天
      const index = chats.value.findIndex(c => c.id === updatedChat.id)
      if (index !== -1) {
        chats.value[index] = updatedChat
      }
    }
  }

  async function updateChatTitle(chatId, newTitle) {
    const chat = chats.value.find(c => c.id === chatId)
    if (chat) {
      chat.title = newTitle
      await saveChat(chat)
    }
  }

  async function deleteChat(chatId) {
    chats.value = chats.value.filter(c => c.id !== chatId)
    await db.chats.delete(chatId)
    if (currentChatId.value === chatId) {
      setCurrentChat(chats.value[0]?.id || null)
    }
  }

  const settingsStore = useSettingsStore()
  const aiSettings = computed(() => settingsStore.aiSettings)

  const sendChatRequest = async (messages, onChunk) => {
    const { apiKey, baseURL, model, maxTokens, temperature, topP, frequencyPenalty, presencePenalty } = aiSettings.value

    if (!apiKey) {
      throw new Error('API 密钥缺失。请在 AI 设置中设置它。')
    }

    const openai = new OpenAI({
      baseURL: baseURL || 'https://api.deepseek.com',
      apiKey: apiKey,
      dangerouslyAllowBrowser: true // Add this line
    });

    try {
      const stream = await openai.chat.completions.create({
        messages,
        model: model || "deepseek-chat",
        max_tokens: maxTokens,
        temperature,
        top_p: topP,
        frequency_penalty: frequencyPenalty,
        presence_penalty: presencePenalty,
        stream: true,
      });

      for await (const part of stream) {
        const content = part.choices[0]?.delta?.content || '';
        if (content) {
          onChunk(content);
        }
      }
    } catch (error) {
      console.error('发送聊天请求时出错:', error);
      throw error;
    }
  }

  const sendMessage = async (message) => {
    if (!currentChat.value) return

    const userMessage = { role: 'user', content: message }
    await addMessageToCurrentChat(userMessage)

    try {
      let assistantMessage = { role: 'assistant', content: '' }
      await addMessageToCurrentChat(assistantMessage)

      await sendChatRequest(currentChat.value.messages, (chunk) => {
        assistantMessage.content += chunk
        updateLastMessage(assistantMessage)
      })

      return assistantMessage
    } catch (error) {
      console.error('调用 AI API 时出错:', error)
      throw error
    }
  }

  const updateLastMessage = async (message) => {
    if (currentChat.value) {
      const updatedChat = JSON.parse(JSON.stringify(currentChat.value))
      updatedChat.messages[updatedChat.messages.length - 1] = message
      updatedChat.timestamp = new Date().toISOString()
      await saveChat(updatedChat)
      currentChat.value = updatedChat
      const index = chats.value.findIndex(c => c.id === updatedChat.id)
      if (index !== -1) {
        chats.value[index] = updatedChat
      }
    }
  }

  async function summarizeAndUpdateChat(chatId) {
    const chat = chats.value.find(c => c.id === chatId)
    if (!chat || chat.messages.length === 0) return

    // 检查是否有新消息需要总结
    if (chat.messages.length <= chat.lastSummarizedMessageCount) {
      console.log('No new messages to summarize')
      return
    }

    try {
      const summary = await generateChatSummary(chat.messages)
      const newTitle = summary.slice(0, 50) + (summary.length > 50 ? '...' : '')

      chat.title = newTitle
      chat.lastSummarizedMessageCount = chat.messages.length
      await saveChat(chat)

      // Update the chat in the chats array
      const index = chats.value.findIndex(c => c.id === chatId)
      if (index !== -1) {
        chats.value[index] = chat
      }

      console.log('Chat summary generated and title updated')
    } catch (error) {
      console.error('Failed to summarize chat:', error)
    }
  }

  async function summarizeAllChats() {
    for (const chat of chats.value) {
      if (chat.messages.length > chat.lastSummarizedMessageCount) {
        await summarizeAndUpdateChat(chat.id)
      }
    }
  }

  async function generateChatSummary(messages) {
    const prompt = [
      { role: 'system', content: 'Please summarize the following conversation in a concise manner, suitable for use as a chat title.' },
      ...messages
    ]

    try {
      let summary = ''
      await sendChatRequest(prompt, (chunk) => {
        summary += chunk
      })
      return summary.trim()
    } catch (error) {
      console.error('Error generating chat summary:', error)
      throw error
    }
  }

  return {
    chats,
    currentChatId,
    currentChat,
    isInitialized,
    initializeChats,
    createNewChat,
    setCurrentChat,
    addMessageToCurrentChat,
    updateChatTitle,
    deleteChat,
    sendChatRequest,
    initializeAIChatHistory,
    sendMessage,
    updateLastMessage,
    summarizeAndUpdateChat,
    summarizeAllChats,
  }
})