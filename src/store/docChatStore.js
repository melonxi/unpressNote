import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import Dexie from 'dexie'
import { ElMessage } from 'element-plus'
import OpenAI from "openai"
import { useSettingsStore } from './settingsStore'
import { useNoteStore } from './noteStore'
import { useRagStore } from './ragStore'
import { ChatOpenAI } from "@langchain/openai"
import { Ollama } from "@langchain/ollama"
import { StringOutputParser } from "@langchain/core/output_parsers"
import { ChatPromptTemplate } from "@langchain/core/prompts"
import { RunnableSequence } from "@langchain/core/runnables"
import { ChatOllama } from "@langchain/ollama"

const db = new Dexie('DocChatDB')
db.version(1).stores({
  docChats: '++id, noteId, title, messages, timestamp, lastSummarizedMessageCount',
})

export const useDocChatStore = defineStore('docChat', () => {
  const noteStore = useNoteStore()
  const settingsStore = useSettingsStore()
  const ragStore = useRagStore()

  const docChats = ref([])
  const currentDocChatId = ref(null)
  const currentDocChat = ref(null)
  const isInitialized = ref(false)
  const isGenerating = ref(false)
  const isInterrupted = ref(false)
  const abortController = ref(null)

  const currentProfile = computed(() => settingsStore.currentProfile)

  const selectedDocChats = ref([])
  const isSelectionMode = ref(false)

  // 新增 RAG 聊天相关的状态和方法
  const isRagChatInitialized = ref(false)
  const ragChatMessages = ref([])

  async function initializeDocChats() {
    if (!isInitialized.value) {
      try {
        const storedDocChats = await db.docChats.toArray()
        docChats.value = storedDocChats
        isInitialized.value = true
        currentDocChat.value = null
        currentDocChatId.value = null

        // Remove the automatic vector store initialization
        // await ragStore.initializeVectorStore()

        // Remove the automatic addition of all notes to the vector store
        // for (const noteId of Object.keys(noteStore.noteTreeMap)) {
        //   await ragStore.addDocumentToVectorStore(noteId)
        // }
      } catch (error) {
        console.error('Failed to initialize doc chats:', error)
        ElMessage.error('Failed to load doc chat history')
      }
    }
  }

  async function createNewDocChat(noteId) {
    const note = noteStore.noteTreeMap[noteId]
    if (!note) {
      throw new Error('Note not found')
    }

    const newDocChat = {
      id: Date.now(),
      noteId: noteId,
      title: `Chat for: ${note.title}`,
      messages: [],
      timestamp: new Date().toISOString(),
    }
    docChats.value.unshift(newDocChat)
    await saveDocChat(newDocChat)
    setCurrentDocChat(newDocChat.id)
    return newDocChat
  }

  function setCurrentDocChat(docChatId) {
    if (currentDocChatId.value && currentDocChatId.value !== docChatId) {
      summarizeAndUpdateDocChat(currentDocChatId.value)
    }
    currentDocChatId.value = docChatId
    currentDocChat.value = docChatId ? docChats.value.find(chat => chat.id === docChatId) : null
  }

  async function saveDocChat(docChat) {
    try {
      const clonedDocChat = JSON.parse(JSON.stringify(docChat))
      if (clonedDocChat.lastSummarizedMessageCount === undefined) {
        clonedDocChat.lastSummarizedMessageCount = 0
      }
      await db.docChats.put(clonedDocChat)
    } catch (error) {
      console.error('Failed to save doc chat:', error)
      ElMessage.error('Failed to save doc chat')
    }
  }

  async function addMessageToCurrentDocChat(message) {
    if (currentDocChat.value) {
      const updatedDocChat = JSON.parse(JSON.stringify(currentDocChat.value))
      updatedDocChat.messages.push(message)
      updatedDocChat.timestamp = new Date().toISOString()
      await saveDocChat(updatedDocChat)
      currentDocChat.value = updatedDocChat
      const index = docChats.value.findIndex(c => c.id === updatedDocChat.id)
      if (index !== -1) {
        docChats.value[index] = updatedDocChat
      }
    }
  }

  async function updateDocChatTitle(docChatId, newTitle) {
    const docChat = docChats.value.find(c => c.id === docChatId)
    if (docChat) {
      docChat.title = newTitle
      await saveDocChat(docChat)
    }
  }

  async function deleteDocChat(docChatId) {
    docChats.value = docChats.value.filter(c => c.id !== docChatId)
    await db.docChats.delete(docChatId)
    if (currentDocChatId.value === docChatId) {
      setCurrentDocChat(null)
    }
  }

  const sendChatRequest = async (messages, onChunk, signal) => {
    if (!currentProfile.value) {
      throw new Error('No AI profile selected. Please select a profile in settings.')
    }

    const {
      baseURL,
      model,
      temperature,
    } = currentProfile.value

    if (!baseURL) {
      throw new Error('Ollama base URL is missing. Please set it in AI settings.')
    }

    try {
      console.log('Starting streaming request')
      const chatModel = new ChatOllama({
        baseUrl: baseURL,
        model: model,
        temperature: temperature,
      });

      const stream = await chatModel.stream(messages, { signal });

      let fullContent = '';

      for await (const chunk of stream) {
        if (signal.aborted) {
          break;
        }
        const content = chunk.content;
        fullContent += content;
        onChunk({ choices: [{ delta: { content } }] });
      }

      console.log('Streaming request completed, full generated content:', fullContent)

      return { fullContent, usageInfo: null };
    } catch (error) {
      if (error.name === 'AbortError') {
        console.log('Streaming request was interrupted');
        return { fullContent: '', usageInfo: null };
      }
      console.error('Error sending chat request:', error);
      throw error;
    }
  }

  const sendMessage = async (message) => {
    if (!currentDocChat.value) return

    console.log('Starting to send message:', message)
    const userMessage = { role: 'user', content: message }
    await addMessageToCurrentDocChat(userMessage)

    try {
      isGenerating.value = true
      console.log('Creating new AbortController')
      abortController.value = new AbortController()
      let assistantMessage = { role: 'assistant', content: '' }
      await addMessageToCurrentDocChat(assistantMessage)

      // Perform RAG query
      const ragResult = await ragStore.performRAG(message)

      // Prepare messages for the AI, including RAG context
      const messagesForAI = [
        ...currentDocChat.value.messages.slice(0, -1), // Exclude the empty assistant message
        { role: 'system', content: `Use the following context to help answer the user's question: ${ragResult}` },
        userMessage
      ]

      const { fullContent, usageInfo } = await sendChatRequest(
        messagesForAI,
        (chunk) => {
          console.log('Received chunk:', chunk)
          assistantMessage.content += chunk.choices[0]?.delta?.content || ''
          updateLastMessage(assistantMessage)
        },
        abortController.value.signal
      );

      console.log('Message sending completed')
      return assistantMessage
    } catch (error) {
      console.error('Error in sendMessage:', error)
      if (error.name === 'AbortError') {
        console.log('Handling interrupted error')
        const interruptedMessage = ' [Generation interrupted]'
        assistantMessage.content += interruptedMessage
        await updateLastMessage(assistantMessage)
      } else {
        console.error('Error calling AI API:', error)
        throw error
      }
    } finally {
      console.log('Resetting generation state')
      isGenerating.value = false
      abortController.value = null
    }
  }

  const updateLastMessage = async (message) => {
    if (currentDocChat.value) {
      const updatedDocChat = JSON.parse(JSON.stringify(currentDocChat.value))
      updatedDocChat.messages[updatedDocChat.messages.length - 1] = message
      updatedDocChat.timestamp = new Date().toISOString()
      await saveDocChat(updatedDocChat)
      currentDocChat.value = updatedDocChat
      const index = docChats.value.findIndex(c => c.id === updatedDocChat.id)
      if (index !== -1) {
        docChats.value[index] = updatedDocChat
      }
    }
  }

  async function summarizeAndUpdateDocChat(docChatId) {
    const docChat = docChats.value.find(c => c.id === docChatId)
    if (!docChat || docChat.messages.length === 0) return

    if (docChat.messages.length <= docChat.lastSummarizedMessageCount) {
      console.log('No new messages to summarize')
      return
    }

    try {
      console.log('Starting to summarize doc chat')
      const summary = await generateDocChatSummary(docChat.messages)
      const newTitle = summary.slice(0, 50) + (summary.length > 50 ? '...' : '')

      docChat.title = newTitle
      docChat.lastSummarizedMessageCount = docChat.messages.length
      await saveDocChat(docChat)

      const index = docChats.value.findIndex(c => c.id === docChatId)
      if (index !== -1) {
        docChats.value[index] = docChat
      }

      console.log('Doc chat summary generated and title updated')
    } catch (error) {
      console.error('Failed to summarize doc chat:', error)
    }
  }

  async function generateDocChatSummary(messages) {
    const prompt = [
      { role: 'system', content: 'Please summarize this conversation concisely for use as a chat title, in no more than 10 words.' },
      ...messages
    ]

    try {
      console.log('Starting to generate doc chat summary')
      const tempController = new AbortController()

      const { fullContent } = await sendChatRequest(
        prompt,
        () => {}, // We don't need to handle each chunk
        tempController.signal
      )

      console.log('Doc chat summary generation completed:', fullContent.trim())
      return fullContent.trim()
    } catch (error) {
      console.error('Error generating doc chat summary:', error)
      throw error
    }
  }

  const stopGeneration = () => {
    if (abortController.value) {
      console.log('Triggering generation interruption')
      abortController.value.abort()
      isGenerating.value = false
      isInterrupted.value = true
      console.log('Generation state reset')
    } else {
      console.log('No ongoing generation to interrupt')
    }
  }

  function toggleSelectionMode() {
    isSelectionMode.value = !isSelectionMode.value
    if (!isSelectionMode.value) {
      selectedDocChats.value = []
    }
  }

  function setSelectedDocChats(chatIds) {
    selectedDocChats.value = chatIds
  }

  async function batchDeleteDocChats(chatIds) {
    for (const chatId of chatIds) {
      await deleteDocChat(chatId)
    }
    selectedDocChats.value = []
  }

  // 新增 RAG 聊天相关的方法
  const initializeRagChat = async () => {
    if (!isRagChatInitialized.value) {
      await ragStore.initializeVectorStore()
      isRagChatInitialized.value = true
    }
  }

  const sendRagChatMessage = async (message) => {
    if (!isRagChatInitialized.value) {
      await initializeRagChat()
    }

    const userMessage = { role: 'user', content: message }
    ragChatMessages.value.push(userMessage)

    try {
      let llm
      const currentProfile = settingsStore.currentProfile

      if (currentProfile.provider === 'openai') {
        llm = new ChatOpenAI({
          modelName: currentProfile.model,
          temperature: currentProfile.temperature,
          openAIApiKey: currentProfile.apiKey,
        })
      } else if (currentProfile.provider === 'ollama') {
        llm = new Ollama({
          baseUrl: currentProfile.ollama.baseUrl,
          model: currentProfile.ollama.model,
        })
      } else {
        throw new Error('Unsupported AI provider')
      }

      const ragPrompt = ChatPromptTemplate.fromTemplate(`
        You are an assistant for question-answering tasks. Use the following pieces of retrieved context to answer the question. If you don't know the answer, just say that you don't know. Use three sentences maximum and keep the answer concise.
        Question: {question} 
        Context: {context} 
        Answer:
      `)

      const ragChain = RunnableSequence.from([
        {
          context: (input) => ragStore.performRAG(input.question),
          question: (input) => input.question,
        },
        ragPrompt,
        llm,
        new StringOutputParser(),
      ])

      const response = await ragChain.invoke({
        question: message,
      })

      const assistantMessage = { role: 'assistant', content: response }
      ragChatMessages.value.push(assistantMessage)

      return assistantMessage
    } catch (error) {
      console.error('Error in RAG chat:', error)
      throw error
    }
  }

  return {
    docChats,
    currentDocChatId,
    currentDocChat,
    isInitialized,
    initializeDocChats,
    createNewDocChat,
    setCurrentDocChat,
    addMessageToCurrentDocChat,
    updateDocChatTitle,
    deleteDocChat,
    sendChatRequest,
    sendMessage,
    updateLastMessage,
    summarizeAndUpdateDocChat,
    isGenerating,
    isInterrupted,
    stopGeneration,
    generateDocChatSummary,
    selectedDocChats,
    isSelectionMode,
    toggleSelectionMode,
    setSelectedDocChats,
    batchDeleteDocChats,
    //updateRagForNote,
    isRagChatInitialized,
    ragChatMessages,
    initializeRagChat,
    sendRagChatMessage,
  }
})
