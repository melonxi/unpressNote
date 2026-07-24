/// <reference types="vite/client" />

import type { ElectronAPI } from './types/ipc'

export {}

declare global {
  interface Window {
    electronAPI: ElectronAPI
    handleMarkdownLink: (url: string) => void
    handleEditorLink: (url: string) => void
  }
}
