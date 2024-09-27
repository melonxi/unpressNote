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
  const isGenerating = ref(false)
  const abortController = ref(null)

  const selectedChats = ref([])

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

  const sendChatRequest = async (messages, onChunk, signal) => {
    const { apiKey, baseURL, model, maxTokens, temperature, topP, frequencyPenalty, presencePenalty } = aiSettings.value

    if (!apiKey) {
      throw new Error('API 密钥缺失。请在 AI 设置中设置它。')
    }

    const openai = new OpenAI({
      baseURL: baseURL || 'https://api.deepseek.com',
      apiKey: apiKey,
      dangerouslyAllowBrowser: true
    });

    try {
      console.log('开始流式请求')
      const stream = await openai.chat.completions.create({
        messages,
        model: model || "deepseek-chat",
        max_tokens: maxTokens,
        temperature,
        top_p: topP,
        frequency_penalty: frequencyPenalty,
        presence_penalty: presencePenalty,
        stream: true,
        signal: signal
      });

      let fullContent = '';

      for await (const part of stream) {
        if (signal && signal.aborted) {
          console.log('检测到中断信号，退出流式处理循环')
          break;
        }
        const content = part.choices[0]?.delta?.content || '';
        if (content) {
          fullContent += content;
          onChunk(content);
        }
      }

      console.log('流式请求完成，完整生成内容：', fullContent)
    } catch (error) {
      if (error.name === 'AbortError') {
        console.log('流被中断')
        throw error;
      }
      console.error('发送聊天请求时出错:', error);
      throw error;
    }
  }

  const sendMessage = async (message) => {
    if (!currentChat.value) return

    console.log('开始发送消息:', message)
    const userMessage = { role: 'user', content: message }
    await addMessageToCurrentChat(userMessage)

    try {
      isGenerating.value = true
      console.log('创建新的 AbortController')
      abortController.value = new AbortController()
      let assistantMessage = { role: 'assistant', content: '' }
      await addMessageToCurrentChat(assistantMessage)

      await sendChatRequest(currentChat.value.messages, (chunk) => {
        assistantMessage.content += chunk
        updateLastMessage(assistantMessage)
      }, abortController.value.signal)

      console.log('消息发送完成')
      return assistantMessage
    } catch (error) {
      if (error.name === 'AbortError') {
        console.log('处理中断错误')
        const interruptedMessage = ' [生成已中断]'
        assistantMessage.content += interruptedMessage
        await updateLastMessage(assistantMessage)
      } else {
        console.error('调用 AI API 时出错:', error)
        throw error
      }
    } finally {
      console.log('重置生成状态')
      isGenerating.value = false
      abortController.value = null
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
      console.log('开始总结聊天')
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

  async function generateChatSummary(messages) {
    const prompt = [
      { role: 'system', content: '请简洁地总结这段对话，以便用作聊天标题,绝对不要超过10个字。' },
      ...messages
    ]

    try {
      console.log('开始生成聊天摘要')
      let summary = ''
      const tempController = new AbortController() // 创建一个临时的 AbortController
      await sendChatRequest(prompt, (chunk) => {
        summary += chunk
      }, tempController.signal) // 使用临时 AbortController 的 signal
      console.log('聊天摘要生成完成:', summary.trim())
      return summary.trim()
    } catch (error) {
      console.error('Error generating chat summary:', error)
      throw error
    }
  }

  async function summarizeAllChats() {
    for (const chat of chats.value) {
      if (chat.messages.length > chat.lastSummarizedMessageCount) {
        await summarizeAndUpdateChat(chat.id)
      }
    }
  }

  const stopGeneration = () => {
    if (abortController.value) {
      console.log('触发中断生成')
      abortController.value.abort()
      isGenerating.value = false
      console.log('生成状态已重置')
    } else {
      console.log('没有正在进行的生成可以中断')
    }
  }

  function setSelectedChats(chatIds) {
    selectedChats.value = chatIds
  }

  async function batchDeleteChats(chatIds) {
    for (const chatId of chatIds) {
      await deleteChat(chatId)
    }
    selectedChats.value = []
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
    isGenerating,
    stopGeneration,
    generateChatSummary,
    selectedChats,
    setSelectedChats,
    batchDeleteChats,
  }
})