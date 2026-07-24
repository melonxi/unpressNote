import type { BrowserWindow, IpcMain, IpcRenderer } from 'electron'

/**
 * P1 编译烟雾类型：确认 Electron 类型可在不改变现有 CommonJS 入口的前提下解析。
 * P2 将在此目录附近建立跨进程的正式 IPC 契约。
 */
export interface ElectronTypecheckSmoke {
  mainWindow: BrowserWindow | null
  ipcMain: IpcMain
  ipcRenderer: IpcRenderer
}
