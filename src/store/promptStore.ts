import { defineStore } from 'pinia'

export interface AiCommand {
  label: string
  prompt: string
}

interface PromptState {
  aiCommands: AiCommand[]
}

const DEFAULT_AI_COMMANDS: readonly AiCommand[] = [
  { label: '翻译', prompt: '将以下文本翻译成中文，如果原文是中文，请翻译成英文：' },
  { label: '解释', prompt: '请解释以下内容，包括所有细节：' },
  { label: '扩写', prompt: '请扩写以下内容，使其更加详细：' },
  { label: '改写', prompt: '请用不同的风格改写以下内容：' },
  { label: '总结', prompt: '请总结以下内容：' },
  { label: '优化', prompt: '请优化以下内容，使其更加流畅：' },
  { label: '校对', prompt: '请校对以下内容，指出其中的错别字，语法错误，逻辑错误等问题：' },
]

export const usePromptStore = defineStore('prompt', {
  state: (): PromptState => ({
    aiCommands: [],
  }),

  actions: {
    initializeStore(): void {
      const storedCommands = localStorage.getItem('aiCommands')
      if (storedCommands) {
        this.aiCommands = JSON.parse(storedCommands) as AiCommand[]
      } else {
        this.aiCommands = DEFAULT_AI_COMMANDS.map((command) => ({ ...command }))
        this.saveToLocalStorage()
      }
    },

    saveToLocalStorage(): void {
      localStorage.setItem('aiCommands', JSON.stringify(this.aiCommands))
    },

    updateCommand(index: number, updatedCommand: AiCommand): void {
      this.aiCommands[index] = updatedCommand
      this.saveToLocalStorage()
    },

    addCommand(newCommand: AiCommand): void {
      this.aiCommands.push(newCommand)
      this.saveToLocalStorage()
    },

    removeCommand(index: number): void {
      this.aiCommands.splice(index, 1)
      this.saveToLocalStorage()
    },

    moveCommand(fromIndex: number, toIndex: number): void {
      const [removed] = this.aiCommands.splice(fromIndex, 1)
      this.aiCommands.splice(toIndex, 0, removed!)
      this.saveToLocalStorage()
    },

    getCommandIdentifier(label: string): string {
      return label.toLowerCase().replace(/\s+/g, '_')
    },
  },
})
