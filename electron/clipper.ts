import { JSDOM } from 'jsdom'
import { Readability } from '@mozilla/readability'
import { BrowserWindow } from 'electron'

export interface ClipProgress { status: 'loading' | 'success' | 'error'; message: string }
export interface ClippedContent { title: string; content: string }

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : '未知错误' }

export async function clipWebContent(url: string, progressCallback?: (progress: ClipProgress) => void): Promise<ClippedContent> {
  let window: BrowserWindow | null = null
  try {
    progressCallback?.({ status: 'loading', message: '正在创建浏览器窗口...' })
    window = new BrowserWindow({ width: 1920, height: 1080, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, javascript: true } })
    progressCallback?.({ status: 'loading', message: '正在加载页面...' }); await window.loadURL(url)
    progressCallback?.({ status: 'loading', message: '等待页面加载完成...' })
    await window.webContents.executeJavaScript(`new Promise((resolve) => { if (document.readyState === 'complete') resolve(); else window.addEventListener('load', resolve); })`)
    progressCallback?.({ status: 'loading', message: '正在获取页面内容...' })
    const content = String(await window.webContents.executeJavaScript('document.documentElement.outerHTML'))
    progressCallback?.({ status: 'loading', message: '正在解析页面...' })
    const article = new Readability(new JSDOM(content, { url }).window.document).parse()
    if (!article) {
      const title = String(await window.webContents.executeJavaScript('document.title'))
      return { title: title || '未命名页面', content }
    }
    progressCallback?.({ status: 'success', message: '页面解析完成' })
    return { title: article.title || '未命名页面', content: article.content || content }
  } catch (error) {
    const message = errorMessage(error); progressCallback?.({ status: 'error', message: `剪藏失败: ${message}` }); console.error('Error clipping web content:', error); throw new Error(`剪藏失败: ${message}`)
  } finally { if (window && !window.isDestroyed()) window.destroy() }
}
