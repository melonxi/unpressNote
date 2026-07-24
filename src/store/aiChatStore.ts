import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import Dexie, { type Table } from 'dexie'
import { ElMessage } from 'element-plus'
import { useSettingsStore } from './settingsStore'
import { generateChatCompletion, streamChatCompletion } from '../services/aiGeneration/ipcClient'

import type { UsageInfo } from '../services/aiGeneration/ipcClient'
import type { ChatMessage, GenerateRequest } from '../types/ipc'

type ChatId = number

interface ChatRecord {
  id: ChatId
  title: string
  messages: ChatMessage[]
  timestamp: string
  lastSummarizedMessageCount?: number
}

interface AiChatDatabase extends Dexie {
  chats: Table<ChatRecord, ChatId>
}

interface ChatStreamChunk {
  choices: Array<{ delta: { content?: string } }>
}

interface SingleTurnResult {
  response: string
  usage: UsageInfo | null
  isComplete: boolean
  error?: string | undefined
}

interface FimCompletionResult {
  choices: Array<{
    text: string
    index: number
    finish_reason: unknown
  }>
  usage: UsageInfo | null
}

type GenerationOptions = Record<string, unknown>

const db = new Dexie('AIChatDB') as AiChatDatabase
db.version(1).stores({
  chats: '++id, title, messages, timestamp, lastSummarizedMessageCount',
})

export const useAIStore = defineStore('ai', () => {
  const chats = ref<ChatRecord[]>([])
  const currentChatId = ref<ChatId | null>(null)
  const currentChat = ref<ChatRecord | null>(null)
  const isInitialized = ref(false)
  const isGenerating = ref(false)
  const isInterrupted = ref(false)
  const abortController = ref<AbortController | null>(null)
  const selectedChats = ref<ChatId[]>([])
  const totalTokens = ref(0)
  const isSelectionMode = ref(false)
  const currentChatTokens = ref(0)
  const settingsStore = useSettingsStore()
  const currentChatProfile = computed(() => settingsStore.currentChatProfile)
  const currentAutocompleteProfile = computed(() => settingsStore.currentAutocompleteProfile)

  async function initializeChats(): Promise<void> {
    if (!isInitialized.value) {
      try {
        const storedChats = await db.chats.toArray()
        chats.value = storedChats
        isInitialized.value = true
        // 移自动设置第一个聊天为当前聊天的逻辑
        currentChat.value = null
        currentChatId.value = null
      } catch (error) {
        console.error('Failed to initialize chats:', error)
        ElMessage.error('Failed to load chat history')
      }
    }
  }

  // 添加这个新函数作为 initializeChats 的别名
  async function initializeAIChatHistory(): Promise<void> {
    return initializeChats()
  }

  async function createNewChat(): Promise<ChatRecord> {
    const newChat: ChatRecord = {
      id: Date.now(),
      title: 'New Chat',
      messages: [],
      timestamp: new Date().toISOString(),
    }
    chats.value.unshift(newChat)  // 添加到数组开头
    await saveChat(newChat)
    setCurrentChat(newChat.id)
    return newChat  // 返回新创建的聊天
  }

  function setCurrentChat(chatId: ChatId | null) {
    if (currentChatId.value && currentChatId.value !== chatId) {
      summarizeAndUpdateChat(currentChatId.value)
    }
    currentChatId.value = chatId
    currentChat.value = chats.value.find(chat => chat.id === chatId) || null
  }

  async function saveChat(chat: ChatRecord): Promise<void> {
    try {
      const clonedChat = JSON.parse(JSON.stringify(chat)) as ChatRecord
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

  async function addMessageToCurrentChat(message: ChatMessage): Promise<void> {
    if (currentChat.value) {
      const updatedChat = JSON.parse(JSON.stringify(currentChat.value)) as ChatRecord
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

  async function updateChatTitle(chatId: ChatId, newTitle: string): Promise<void> {
    const chat = chats.value.find(c => c.id === chatId)
    if (chat) {
      chat.title = newTitle
      await saveChat(chat)
    }
  }

  async function deleteChat(chatId: ChatId): Promise<void> {
    chats.value = chats.value.filter(c => c.id !== chatId)
    await db.chats.delete(chatId)
    if (currentChatId.value === chatId) {
      setCurrentChat(chats.value[0]?.id || null)
    }
  }

  const sendChatRequest = async (
    messages: ChatMessage[],
    onChunk: (chunk: ChatStreamChunk) => void,
    signal: AbortSignal,
    options: GenerationOptions = {},
  ): Promise<{ fullContent: string; usageInfo: UsageInfo | null }> => {
    if (!currentChatProfile.value) {
      throw new Error('未选择 AI 配置文件。请在设置中选择一个Chat配置文件')
    }

    const result = await streamChatCompletion({
      profile: currentChatProfile.value,
      messages,
      options,
      signal,
      onToken: (content) => {
        onChunk?.({ choices: [{ delta: { content } }] })
      },
    })

    return {
      fullContent: result.fullContent ?? result.text,
      usageInfo: result.usageInfo,
    }
  }

  const singleTurnConversation = async (
    message: string,
    onChunk?: (content: string) => void,
    continueFromContent = '',
    options: GenerationOptions = {},
  ): Promise<SingleTurnResult> => {
    if (!currentChatProfile.value) {
      throw new Error('未选择 AI 配置文件。请在中选择一个配置文件。')
    }

    const userMessage: ChatMessage = { role: 'user', content: message }
    const messages: ChatMessage[] = [userMessage]
    let assistantMessage: ChatMessage = { role: 'assistant', content: continueFromContent }

    if (continueFromContent) {
      messages.push({ role: 'assistant', content: continueFromContent })
    }

    try {
      console.log('开始单轮对话')
      isGenerating.value = true
      isInterrupted.value = false
      abortController.value = new AbortController()
      const result = onChunk
        ? await sendChatRequest(
            messages,
            (chunk) => {
              const content = chunk.choices[0]?.delta?.content || ''
              assistantMessage.content += content
              onChunk(content)
            },
            abortController.value.signal,
            options
          )
        : await generateChatCompletion({
            profile: currentChatProfile.value,
            messages,
            options,
            signal: abortController.value.signal,
          } as GenerateRequest)

      const fullContent = result.fullContent
      const usageInfo = result.usageInfo

      if (!onChunk) {
        assistantMessage.content = fullContent
      }

      console.log('单轮对话完成')
      console.log('Usage information:', usageInfo)

      return {
        response: assistantMessage.content,
        usage: usageInfo,
        isComplete: !isInterrupted.value
      }
    } catch (error) {
      console.error('Error in singleTurnConversation:', error)
      return { 
        response: assistantMessage.content, 
        usage: null, 
        isComplete: false,
        error: (error as { message?: string }).message
      }
    } finally {
      isGenerating.value = false
      abortController.value = null
    }
  }

  const multiTurnConversation = async (message: string): Promise<ChatMessage | undefined> => {
    if (!currentChat.value) return

    console.log('开始多轮对话:', message)
    const userMessage: ChatMessage = { role: 'user', content: message }
    let assistantMessage: ChatMessage | null = null
    await addMessageToCurrentChat(userMessage)

    try {
      isGenerating.value = true
      console.log('创建新的 AbortController')
      abortController.value = new AbortController()
      assistantMessage = { role: 'assistant', content: '' }
      await addMessageToCurrentChat(assistantMessage)

      const { fullContent: _fullContent, usageInfo } = await sendChatRequest(
        currentChat.value!.messages,
        (chunk) => {
          //console.log('Received chunk:', chunk)
          assistantMessage!.content += chunk.choices[0]?.delta?.content || ''
          updateLastMessage(assistantMessage!)
        },
        abortController.value.signal
      );

      // 更新 token 计数
      if (usageInfo) {
        console.log('Usage information:', usageInfo)
        currentChatTokens.value = usageInfo.total_tokens!
        totalTokens.value += usageInfo.total_tokens!
        console.log('Updated total tokens:', totalTokens.value)
        console.log('Current chat tokens:', currentChatTokens.value)
      } else {
        console.log('No usage information available')
      }

      console.log('多轮对话完成')
      return assistantMessage
    } catch (error) {
      console.error('Error in multiTurnConversation:', error)
      if ((error as { name?: unknown }).name === 'AbortError' && assistantMessage) {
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

  const updateLastMessage = async (message: ChatMessage): Promise<void> => {
    if (currentChat.value) {
      const updatedChat = JSON.parse(JSON.stringify(currentChat.value)) as ChatRecord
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

  async function summarizeAndUpdateChat(chatId: ChatId): Promise<void> {
    const chat = chats.value.find(c => c.id === chatId)
    if (!chat || chat.messages.length === 0) return

    // 检查是否有新消息需要总结
    if (chat.messages.length <= chat.lastSummarizedMessageCount!) {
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

  async function generateChatSummary(messages: ChatMessage[]): Promise<string> {
    // 创建一个新的消息数组，包含系统消息和原始消息
    const summaryMessages: ChatMessage[] = [
      {
        role: 'system',
        content: '请简洁地总结以下对话，以用作这段对话的标，不要超过50个字符。'
      },
      {
          "role": "user",
          "content": "为什么Notion可以被很多人使用"
      },
      {
          "role": "assistant",
          "content": "Notion作为一个多功能笔记和知识管理工具，能够被很多人所喜爱和广泛使用，主要得益于以下几个方面的原因：\n\n1. **灵活性与可定制性**：Notion允许用户根据自己的需求自定义页面布局、样式和插件。种高度的个性化定制使得Notion可以适应各种不同的工作或学习场景。\n\n2. **协作功能强大**：Notion提供了大的协作工具，包括实时同步编辑、评论、版本控制等特性，非常合团队项目管理或者与他人共享文档时使用。\n\n3. **跨平台支持**：Notion可以在多种设备和操作系统上运行，包括iOS、Android、Windows、Mac以及网页端。这意味着用户可以随时随地访问自己的数据。\n\n4. **丰富的插件生态系统**：Notion拥有庞大的插件市场（即插件商店），通过安装合适的插件，用户可以获得更广泛的功能来满足特定需求，比如时间管理、日程安排、任务列表等。\n\n5. **易于学习和使用**：尽管功能强大，Notion的界面友好且易于上手。它提供了详细的文档教程和视频指南，帮助新用户快速掌握基本操作，并深入了解其全部潜力。\n\n6. **强大的搜索功能**：Notion内置了强大的搜索工具，在庞大的笔记结构中能够迅速找到所需的条目。\n\n7. **社区活跃**：Notion有一个积极的开发者社区以及广泛的用户群。这不仅有助于技术问题的解决，也促进了新功能和改进的提出与实现。\n\n综上所述，这些特性使得Notion成为一个适合个人使用、团队协作以及专业项目管理等多种需求的强大工具。"
      },
      ...messages // 开原始消息数组
    ];

    try {
      console.log('开始生成聊天摘要');
      console.log('消息数组:', summaryMessages);
      const tempController = new AbortController();

      const { fullContent } = await sendChatRequest(
        summaryMessages,
        () => {}, // 我们不需要处理每个 chunk
        tempController.signal
      );

      console.log('聊天摘要生成完成:', fullContent.trim());
      return fullContent.trim();
    } catch (error) {
      console.error('Error generating chat summary:', error);
      throw error;
    }
  }

  async function summarizeAllChats(): Promise<void> {
    for (const chat of chats.value) {
      if (chat.messages.length > chat.lastSummarizedMessageCount!) {
        await summarizeAndUpdateChat(chat.id)
      }
    }
  }

  const stopGeneration = () => {
    if (abortController.value) {
      console.log('触发中断生成')
      abortController.value.abort()
      isGenerating.value = false
      isInterrupted.value = true
      console.log('生成状态已重置')
    } else {
      console.log('没有正在进行的生成可以中断')
    }
  }

  function setSelectedChats(chatIds: ChatId[]) {
    selectedChats.value = chatIds
  }

  async function batchDeleteChats(chatIds: ChatId[]): Promise<void> {
    for (const chatId of chatIds) {
      await deleteChat(chatId)
    }
    selectedChats.value = []
  }

  function toggleSelectionMode() {
    isSelectionMode.value = !isSelectionMode.value
    if (!isSelectionMode.value) {
      selectedChats.value = []
    }
  }

  async function editMessage(chatId: ChatId, messageIndex: number, newContent: string): Promise<void> {
    const chat = chats.value.find(c => c.id === chatId)
    if (chat && chat.messages[messageIndex]) {
      chat.messages[messageIndex].content = newContent
      await saveChat(chat)
      
      // If editing the current chat, update currentChat
      if (currentChat.value && currentChat.value.id === chatId) {
        currentChat.value = JSON.parse(JSON.stringify(chat)) as ChatRecord
      }

      // Remove all messages after the edited message
      chat.messages.splice(messageIndex + 1)
      currentChat.value!.messages.splice(messageIndex + 1)

      // Save the updated chat
      await saveChat(chat)
    }
  }

  const sendMessageWithContext = async (_message: string, _editedIndex: number): Promise<void> => {
    // ... existing code ...
  }

  const refreshCurrentChat = () => {
    if (currentChat.value) {
      currentChat.value = JSON.parse(JSON.stringify(currentChat.value)) as ChatRecord
    }
  }

  const editAndResendMessage = async (
    chatId: ChatId,
    messageIndex: number,
    newContent: string,
  ): Promise<ChatMessage | undefined> => {
    const chat = chats.value.find(c => c.id === chatId)
    if (chat && chat.messages[messageIndex]) {
      // 更新消息内容
      chat.messages[messageIndex].content = newContent
      
      // 移除编辑的消息之后的所有消息
      chat.messages.splice(messageIndex + 1)
      
      // 保存更新后的聊天
      await saveChat(chat)
      
      // 更新currentChat
      if (currentChat.value && currentChat.value.id === chatId) {
        currentChat.value = JSON.parse(JSON.stringify(chat)) as ChatRecord
      }
      
      // 发送新消息并获取AI响应
      const response = await multiTurnConversation(newContent)
      
      // 确保UI更新
      refreshCurrentChat()
      
      return response
    }
  }

  // 添加新的 FIM 补全方法
  const getFIMCompletion = async (
    prefix: string,
    suffix = '',
    options: GenerationOptions = {},
  ): Promise<FimCompletionResult> => {
    if (!currentAutocompleteProfile.value) {
      throw new Error('未选择自动补全配置文件。请在设置中选择一个Autocomplete配置文件。')
    }

    const systemPrompt: ChatMessage = {
      role: 'system',
      content: `你是一个专业的文本补全助手。你的任务是：
                1. 基于上下文生成自然流畅的文本内容
                2. 保持与上下文一致的写作风格和语气，确保生成内容在语义上自然衔接
                3. 直接输出补全内容，不要添加任何解释或标记，不要重复前文或后文的内容`
    }

    const userPrompt: ChatMessage = {
      role: 'user',
      content: `
                前文：
                ${prefix}
                后文：
                ${suffix}`
    }

    const result = await generateChatCompletion({
      profile: currentAutocompleteProfile.value,
      messages: [systemPrompt, userPrompt],
      options,
    })

    return {
      choices: [{
        text: result.fullContent ?? result.text,
        index: 0,
        finish_reason: result.finishReason || 'stop'
      }],
      usage: result.usageInfo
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
    multiTurnConversation,
    updateLastMessage,
    summarizeAndUpdateChat,
    summarizeAllChats,
    isGenerating,
    isInterrupted,
    stopGeneration,
    generateChatSummary,
    selectedChats,
    setSelectedChats,
    batchDeleteChats,
    totalTokens,
    isSelectionMode,
    toggleSelectionMode,
    currentChatTokens,
    editMessage,
    sendMessageWithContext,
    refreshCurrentChat,
    editAndResendMessage,
    singleTurnConversation,
    getFIMCompletion,
  }
})
