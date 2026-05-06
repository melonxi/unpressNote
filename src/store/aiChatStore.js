import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import Dexie from 'dexie'
import { ElMessage } from 'element-plus'
import OpenAI from "openai"
import { useSettingsStore } from './settingsStore'
import ollama from 'ollama/browser'
import { AzureOpenAI } from "openai"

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
  const isInterrupted = ref(false)
  const abortController = ref(null)
  const selectedChats = ref([])
  const totalTokens = ref(0)
  const isSelectionMode = ref(false)
  const currentChatTokens = ref(0)
  const settingsStore = useSettingsStore()
  const currentChatProfile = computed(() => settingsStore.currentChatProfile)
  const currentAutocompleteProfile = computed(() => settingsStore.currentAutocompleteProfile)

  async function initializeChats() {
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
    return newChat  // 返回新创建的聊天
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

  const sendChatRequest = async (messages, onChunk, signal, options = {}) => {
    if (!currentChatProfile.value) {
      throw new Error('未选择 AI 配置文件。请在设置中选择一个Chat配置文件')
    }

    switch (currentChatProfile.value.interfaceType) {
      case 'ollama':
        return sendOllamaChatRequest(messages, onChunk, signal, options)
      case 'azureOpenai':
        return sendAzureOpenAIChatRequest(messages, onChunk, signal, options)
      case 'openai':
        return sendOpenaiChatRequest(messages, onChunk, signal, options)
      default:
        throw new Error('没有读取到Chat配置文件中合适的接口类型')
    }
  }

  const sendOllamaChatRequest = async (messages, onChunk, signal, options = {}) => {
    const ollamaProfile = currentChatProfile.value.ollama

    if (!ollamaProfile || !ollamaProfile.model) {
      throw new Error('Ollama配置不完整。请在AI设置中设置Ollama模型。')
    }

    try {
      console.log('开始Ollama流式请求')
      console.log('mess：', ollamaProfile)
      const response = await ollama.chat({
        model: ollamaProfile.model,
        messages: messages,
        stream: true,
        baseUrl: ollamaProfile.baseUrl, // 使用 ollama 配置中的 baseUrl
        ...options,
      })

      let fullContent = ''
      for await (const part of response) {
        if (signal.aborted) {
          break
        }
        const content = part.message.content
        fullContent += content
        onChunk({ choices: [{ delta: { content } }] })
      }

      console.log('Ollama流式请求完成，完整生成内容：', fullContent)

      // Ollama目前不提供usage信息，所以我们返回null
      return { fullContent, usageInfo: null }
    } catch (error) {
      if (error.name === 'AbortError') {
        console.log('Ollama流式请求被中断')
        return { fullContent: '', usageInfo: null }
      }
      console.error('发送Ollama聊天请求时出错:', error)
      throw error
    }
  }

  const sendOpenaiChatRequest = async (messages, onChunk, signal, options = {}) => {
    const {
      apiKey,
      baseURL,
      model,  
    } = currentChatProfile.value.openai

    const { 
      max_tokens,
      temperature,
      top_p,
      n,
      frequency_penalty,
      presence_penalty,
      response_format,
      stop,
      stream
    } = currentChatProfile.value.modelOptions

    if (!apiKey) {
      throw new Error('API 密钥缺失。请在 AI Chat设置的当前使用的配置文件中设置它。')
    }

    try {
      // 获取代理服务器端口
      const proxyPort = await window.electronAPI.getProxyPort()
      
      // 创建OpenAI实例，使用本地代理
      const openai = new OpenAI({
        apiKey: apiKey,
        baseURL: baseURL ? `http://localhost:${proxyPort}` : undefined,
        defaultHeaders: baseURL ? {
          'x-target-url': baseURL // 添加原始目标URL作为请求头
        } : undefined,
        dangerouslyAllowBrowser: true
      })

      console.log('开始流式请求')
      const stream = await openai.beta.chat.completions.stream({
        messages,
        model,
        max_tokens,
        temperature,
        top_p,
        frequency_penalty,
        presence_penalty,
        n,
        stop,
        response_format,
        ...options,
      });

      let fullContent = '';
      let usageInfo = null;

      for await (const chunk of stream) {
        if (signal.aborted) {
          stream.abort();
          break;
        }
        const content = chunk.choices[0]?.delta?.content || '';
        fullContent += content;
        onChunk({ choices: [{ delta: { content } }] });
      }

      if (!signal.aborted) {
        const chatCompletion = await stream.finalChatCompletion();
        usageInfo = chatCompletion.usage;
      }

      console.log('流式请求完成，完整生成内容：', fullContent)
      console.log('Usage information:', usageInfo)

      return { fullContent, usageInfo };
    } catch (error) {
      if (error.name === 'AbortError') {
        console.log('流式请求被中断');
        return { fullContent: '', usageInfo: null };
      }
      console.error('发送聊天请求时出错:', error);
      throw error;
    }
  }

  const sendAzureOpenAIChatRequest = async (messages, onChunk, signal, options = {}) => {
    const {
      endpoint,
      apiKey,
      apiVersion,
      deployment,
    } = currentChatProfile.value.azureOpenai

    if (!apiKey || !endpoint || !deployment) {
      throw new Error('Azure OpenAI 配置不完整。请检查设置。')
    }

    const { 
      max_tokens,
      temperature,
      top_p,
      n,
      frequency_penalty,
      presence_penalty,
      response_format,
      stop,
    } = currentChatProfile.value.modelOptions

    const client = new AzureOpenAI({
      apiKey,
      endpoint,
      apiVersion,
      deployment,
      dangerouslyAllowBrowser: true
    })

    try {
      const response = await client.chat.completions.create({
        messages,
        model: deployment,
        max_tokens,
        temperature,
        top_p,
        frequency_penalty,
        presence_penalty,
        n,
        stop,
        response_format,
        stream: true,  // 启用流式响应
        ...options,
      })

      let fullContent = ''
      let usageInfo = null

      // 处理流式响应
      for await (const chunk of response) {
        if (signal.aborted) {
          break
        }
        
        const content = chunk.choices[0]?.delta?.content || ''
        fullContent += content
        onChunk({ choices: [{ delta: { content } }] })
      }

      // 获取最终的使用信息
      if (!signal.aborted && response.usage) {
        usageInfo = response.usage
      }

      return { fullContent, usageInfo }
    } catch (error) {
      if (error.name === 'AbortError') {
        console.log('Azure OpenAI 流式请求被中断')
        return { fullContent: '', usageInfo: null }
      }
      console.error('Azure OpenAI 请求错误:', error)
      throw error
    }
  }

  const singleTurnConversation = async (message, onChunk, continueFromContent = '', options = {}) => {
    if (!currentChatProfile.value) {
      throw new Error('未选择 AI 配置文件。请在中选择一个配置文件。')
    }

    const userMessage = { role: 'user', content: message }
    const messages = [userMessage]

    if (continueFromContent) {
      messages.push({ role: 'assistant', content: continueFromContent })
    }

    try {
      console.log('开始单轮对话')
      isGenerating.value = true
      isInterrupted.value = false
      abortController.value = new AbortController()
      let assistantMessage = { role: 'assistant', content: continueFromContent }

      const { fullContent, usageInfo } = await sendChatRequest(
        messages,
        (chunk) => {
          const content = chunk.choices[0]?.delta?.content || ''
          assistantMessage.content += content
          if (onChunk) {
            onChunk(content)
          }
        },
        abortController.value.signal,
        options
      )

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
        error: error.message
      }
    } finally {
      isGenerating.value = false
      abortController.value = null
    }
  }

  const multiTurnConversation = async (message) => {
    if (!currentChat.value) return

    console.log('开始多轮对话:', message)
    const userMessage = { role: 'user', content: message }
    await addMessageToCurrentChat(userMessage)

    try {
      isGenerating.value = true
      console.log('创建新的 AbortController')
      abortController.value = new AbortController()
      let assistantMessage = { role: 'assistant', content: '' }
      await addMessageToCurrentChat(assistantMessage)

      const { fullContent, usageInfo } = await sendChatRequest(
        currentChat.value.messages,
        (chunk) => {
          //console.log('Received chunk:', chunk)
          assistantMessage.content += chunk.choices[0]?.delta?.content || ''
          updateLastMessage(assistantMessage)
        },
        abortController.value.signal
      );

      // 更新 token 计数
      if (usageInfo) {
        console.log('Usage information:', usageInfo)
        currentChatTokens.value = usageInfo.total_tokens
        totalTokens.value += usageInfo.total_tokens
        console.log('Updated total tokens:', totalTokens.value)
        console.log('Current chat tokens:', currentChatTokens.value)
      } else {
        console.log('No usage information available')
      }

      console.log('多轮对话完成')
      return assistantMessage
    } catch (error) {
      console.error('Error in multiTurnConversation:', error)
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
    // 创建一个新的消息数组，包含系统消息和原始消息
    const summaryMessages = [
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
      isInterrupted.value = true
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

  function toggleSelectionMode() {
    isSelectionMode.value = !isSelectionMode.value
    if (!isSelectionMode.value) {
      selectedChats.value = []
    }
  }

  async function editMessage(chatId, messageIndex, newContent) {
    const chat = chats.value.find(c => c.id === chatId)
    if (chat && chat.messages[messageIndex]) {
      chat.messages[messageIndex].content = newContent
      await saveChat(chat)
      
      // If editing the current chat, update currentChat
      if (currentChat.value && currentChat.value.id === chatId) {
        currentChat.value = JSON.parse(JSON.stringify(chat))
      }

      // Remove all messages after the edited message
      chat.messages.splice(messageIndex + 1)
      currentChat.value.messages.splice(messageIndex + 1)

      // Save the updated chat
      await saveChat(chat)
    }
  }

  const sendMessageWithContext = async (message, editedIndex) => {
    // ... existing code ...
  }

  const refreshCurrentChat = () => {
    if (currentChat.value) {
      currentChat.value = JSON.parse(JSON.stringify(currentChat.value))
    }
  }

  const editAndResendMessage = async (chatId, messageIndex, newContent) => {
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
        currentChat.value = JSON.parse(JSON.stringify(chat))
      }
      
      // 发送新消息并获取AI响应
      const response = await sendMessage(newContent)
      
      // 确保UI更新
      refreshCurrentChat()
      
      return response
    }
  }

  // 添加新的 FIM 补全方法
  const getFIMCompletion = async (prefix, suffix = '', options = {}) => {
    if (!currentAutocompleteProfile.value) {
      throw new Error('未选择自动补全配置文件。请在设置中选择一个Autocomplete配置文件。')
    }

    const systemPrompt = {
      role: 'system',
      content: `你是一个专业的文本补全助手。你的任务是：
                1. 基于上下文生成自然流畅的文本内容
                2. 保持与上下文一致的写作风格和语气，确保生成内容在语义上自然衔接
                3. 直接输出补全内容，不要添加任何解释或标记，不要重复前文或后文的内容`
    }

    const userPrompt = {
      role: 'user',
      content: `
                前文：
                ${prefix}
                后文：
                ${suffix}`
    }

    switch (currentAutocompleteProfile.value.interfaceType) {
      case 'ollama': {
        const ollamaProfile = currentAutocompleteProfile.value.ollama
        if (!ollamaProfile || !ollamaProfile.model) {
          throw new Error('Ollama自动补全配置不完整。请在AI设置中设置Ollama模型。')
        }

        try {
          const response = await ollama.chat({
            model: ollamaProfile.model,
            messages: [systemPrompt, userPrompt],
            baseUrl: ollamaProfile.baseUrl,
            ...options,
          })

          return {
            choices: [{
              text: response.message.content,
              index: 0,
              finish_reason: 'stop'
            }],
            usage: null
          }
        } catch (error) {
          console.error('Ollama自动补全错误:', error)
          throw error
        }
      }
      case 'azureOpenai': {
        const azureConfig = currentAutocompleteProfile.value.azureOpenai
        const { endpoint, apiKey, apiVersion, deployment } = azureConfig

        if (!apiKey || !endpoint || !deployment) {
          throw new Error('Azure OpenAI 自动补全配置不完整。请检查设置。')
        }

        const client = new AzureOpenAI({
          apiKey,
          endpoint,
          apiVersion,
          deployment,
          dangerouslyAllowBrowser: true
        })

        try {
          const response = await client.chat.completions.create({
            messages: [systemPrompt, userPrompt],
            model: deployment,
            ...options,
          })

          return {
            choices: [{
              text: response.choices[0].message.content,
              index: 0,
              finish_reason: response.choices[0].finish_reason
            }],
            usage: response.usage
          }
        } catch (error) {
          console.error('Azure OpenAI 自动补全错误:', error)
          throw error
        }
      }
      case 'openai': {
        const openaiConfig = currentAutocompleteProfile.value.openai
        const { apiKey, baseURL, model } = openaiConfig
        const modelOptions = currentAutocompleteProfile.value.modelOptions

        if (!apiKey) {
          throw new Error('API密钥缺失。请在AI设置的自动补全配置文件中设置它。')
        }

        const openai = new OpenAI({
          baseURL: baseURL || undefined,
          apiKey,
          dangerouslyAllowBrowser: true
        })

        try {
          console.log('OpenAI自动补全提示：', userPrompt.content)
          const response = await openai.chat.completions.create({
            model: model,
            messages: [systemPrompt, userPrompt],
            ...options,
          })

          return {
            choices: [{
              text: response.choices[0].message.content,
              index: 0,
              finish_reason: response.choices[0].finish_reason
            }],
            usage: response.usage
          }
        } catch (error) {
          console.error('OpenAI自动补全错误:', error)
          throw error
        }
      }
      default:
        throw new Error('没有读取到自动补全配置文件中合适的接口类型')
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
