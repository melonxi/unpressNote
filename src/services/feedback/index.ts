/**
 * 统一反馈层 —— 命令式入口。
 *
 * 取代 Element Plus 的 ElMessage / ElMessageBox，是移除 EP 依赖的前置条件。
 * 队列逻辑在 ./feedbackQueue.ts，这里只负责响应式状态、计时器和 Promise 化的对话框。
 *
 * 为什么不用 Pinia：本模块要在 store 内部、路由守卫和 `main.ts` 里被调用，
 * 而那些位置不保证已有 active pinia 实例。模块级 shallowRef 没有这个前提，
 * 也不需要组件上下文——和 EP 的调用方式保持一致，替换调用点才不用改控制流。
 *
 * 用法：
 *   toast.success('已保存')
 *   toast.error('保存失败', { detail: String(error), action: { label: '重试', run: save } })
 *   const task = toast.task('导入中'); task.update({ progress: 0.4 }); task.succeed('导入完成')
 *   if (await confirm({ title: '移到垃圾箱', message: '…', tone: 'danger' })) { … }
 *   const name = await prompt({ title: '重命名', value: note.title })  // 取消返回 null
 */

import { shallowRef } from 'vue'
import {
  FEEDBACK_DURATION,
  type FeedbackAction,
  type FeedbackItem,
  type FeedbackTone,
  dismissFeedbackItem,
  enqueueFeedback,
  updateFeedbackItem,
} from './feedbackQueue'

export type { FeedbackAction, FeedbackItem, FeedbackTone } from './feedbackQueue'

/** 供 UiToastStack 读取。业务代码请用下面的 toast，不要直接改这个数组。 */
export const feedbackItems = shallowRef<FeedbackItem[]>([])

export interface ToastOptions {
  /** 错误详情等次要文字，UI 里折叠展示。 */
  detail?: string
  /** 毫秒；0 表示常驻。不传则按语气取默认档。 */
  duration?: number
  /** 可重试反馈的操作按钮。带按钮的提示不会自动消失。 */
  action?: FeedbackAction
}

interface TimerRecord {
  /** null 表示当前处于暂停状态，只记账不走表。 */
  handle: ReturnType<typeof setTimeout> | null
  /** 剩余毫秒。鼠标悬停暂停时回写，恢复时据此重新起表。 */
  remaining: number
  startedAt: number
}

const timers = new Map<string, TimerRecord>()
let paused = false
let sequence = 0

function nextId(): string {
  sequence += 1
  return `feedback-${sequence}`
}

function clearTimer(id: string): void {
  const record = timers.get(id)
  if (!record) return
  if (record.handle !== null) clearTimeout(record.handle)
  timers.delete(id)
}

function armTimer(id: string, duration: number): void {
  clearTimer(id)
  if (duration <= 0) return
  timers.set(id, {
    // 悬停期间新到的提示先记账不起表，等 resumeTimers 时统一开始计时。
    handle: paused ? null : setTimeout(() => dismiss(id), duration),
    remaining: duration,
    startedAt: Date.now(),
  })
}

function show(
  tone: FeedbackTone,
  message: string,
  options: ToastOptions & { progress?: number | null } = {},
): string {
  const result = enqueueFeedback(
    feedbackItems.value,
    { tone, message, ...options },
    { id: nextId(), now: Date.now() },
  )
  // 被淘汰的条目不能留着计时器，否则它会在几秒后再去 dismiss 一个已不存在的 id。
  const survivingIds = new Set(result.items.map(item => item.id))
  for (const id of [...timers.keys()]) {
    if (!survivingIds.has(id)) clearTimer(id)
  }
  feedbackItems.value = result.items

  const item = result.items.find(candidate => candidate.id === result.id)
  armTimer(result.id, item?.duration ?? 0)
  return result.id
}

function dismiss(id: string): void {
  clearTimer(id)
  feedbackItems.value = dismissFeedbackItem(feedbackItems.value, id)
}

function clear(): void {
  for (const id of [...timers.keys()]) clearTimer(id)
  feedbackItems.value = []
}

/** 鼠标悬停在提示栈上时暂停自动消失，避免正要点「重试」时提示消失。 */
function pauseTimers(): void {
  if (paused) return
  paused = true
  const now = Date.now()
  for (const [id, record] of timers) {
    if (record.handle !== null) clearTimeout(record.handle)
    timers.set(id, {
      handle: null,
      remaining: Math.max(record.remaining - (now - record.startedAt), 200),
      startedAt: now,
    })
  }
}

function resumeTimers(): void {
  if (!paused) return
  paused = false
  for (const [id, record] of [...timers]) {
    timers.set(id, {
      handle: setTimeout(() => dismiss(id), record.remaining),
      remaining: record.remaining,
      startedAt: Date.now(),
    })
  }
}

export interface FeedbackTaskHandle {
  readonly id: string
  /** progress 传 null 表示不确定进度（无法计算百分比的长任务）。 */
  update(patch: { message?: string; detail?: string; progress?: number | null }): void
  succeed(message?: string, options?: ToastOptions): void
  fail(message: string, options?: ToastOptions): void
  dismiss(): void
}

/**
 * 长任务反馈：先占一条常驻提示，再随进度更新，最后原地变成成功或失败。
 * 原地转换而非新开一条，用户视线不用来回跳。
 */
function task(
  message: string,
  options: { detail?: string; progress?: number | null } = {},
): FeedbackTaskHandle {
  const id = show('info', message, { ...options, progress: options.progress ?? null })

  const settle = (tone: FeedbackTone, text: string, settleOptions: ToastOptions = {}): void => {
    if (!feedbackItems.value.some(item => item.id === id)) {
      // 提示已被用户关掉或被淘汰，不要凭空复活它。
      return
    }
    const duration = settleOptions.duration
      ?? (settleOptions.action ? 0 : FEEDBACK_DURATION[tone])
    feedbackItems.value = updateFeedbackItem(feedbackItems.value, id, {
      tone,
      message: text,
      detail: settleOptions.detail,
      action: settleOptions.action,
      progress: undefined,
      duration,
    })
    armTimer(id, duration)
  }

  return {
    id,
    update(patch) {
      feedbackItems.value = updateFeedbackItem(feedbackItems.value, id, patch)
    },
    succeed(text = '已完成', settleOptions) {
      settle('success', text, settleOptions)
    },
    fail(text, settleOptions) {
      settle('error', text, settleOptions)
    },
    dismiss() {
      dismiss(id)
    },
  }
}

export const toast = {
  success: (message: string, options?: ToastOptions) => show('success', message, options),
  error: (message: string, options?: ToastOptions) => show('error', message, options),
  warning: (message: string, options?: ToastOptions) => show('warning', message, options),
  info: (message: string, options?: ToastOptions) => show('info', message, options),
  show: (tone: FeedbackTone, message: string, options?: ToastOptions) => show(tone, message, options),
  task,
  dismiss,
  clear,
  pauseTimers,
  resumeTimers,
}

/* ===== Confirm / Prompt ===== */

export interface ConfirmOptions {
  title: string
  message?: string
  /** 补充说明，字号更小，用于「此操作不可逆」之类的后果提示。 */
  detail?: string
  confirmText?: string
  cancelText?: string
  /** danger 让确认按钮走破坏性样式。 */
  tone?: 'default' | 'danger'
}

export interface PromptOptions extends ConfirmOptions {
  /** 输入框上方的标签，不传则不渲染。 */
  label?: string
  value?: string
  placeholder?: string
  multiline?: boolean
  /** 返回 true 通过校验；返回字符串则作为错误提示显示在输入框下方。 */
  validate?: (value: string) => true | string
}

export interface ConfirmRequest {
  kind: 'confirm'
  options: ConfirmOptions
  resolve: (accepted: boolean) => void
}

export interface PromptRequest {
  kind: 'prompt'
  options: PromptOptions
  resolve: (value: string | null) => void
}

export type DialogRequest = ConfirmRequest | PromptRequest

/** 供 UiPromptDialog 读取的当前请求。同一时刻只渲染一个，其余排队。 */
export const activeDialog = shallowRef<DialogRequest | null>(null)
const dialogQueue: DialogRequest[] = []

function enqueueDialog(request: DialogRequest): void {
  if (activeDialog.value) dialogQueue.push(request)
  else activeDialog.value = request
}

function shiftDialog(): void {
  activeDialog.value = dialogQueue.shift() ?? null
}

/**
 * 与 ElMessageBox.confirm 的关键差异：取消走 resolve(false) 而不是 reject('cancel')。
 * 旧写法逼着每个调用点写 `catch (e) { if (e !== 'cancel') … }`，把「用户取消」和
 * 「操作失败」混在同一个分支里，这层哨兵判断随替换一并删掉。
 */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    enqueueDialog({ kind: 'confirm', options, resolve })
  })
}

/** 取消返回 null；确认返回输入值（已 trim 由调用方决定，这里原样返回）。 */
export function prompt(options: PromptOptions): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    enqueueDialog({ kind: 'prompt', options, resolve })
  })
}

export function acceptActiveDialog(value?: string): void {
  const request = activeDialog.value
  if (!request) return
  if (request.kind === 'prompt') request.resolve(value ?? '')
  else request.resolve(true)
  shiftDialog()
}

export function cancelActiveDialog(): void {
  const request = activeDialog.value
  if (!request) return
  if (request.kind === 'prompt') request.resolve(null)
  else request.resolve(false)
  shiftDialog()
}

/** 仅供测试与热更新使用：清空所有反馈与待决对话框。 */
export function resetFeedbackForTest(): void {
  clear()
  while (dialogQueue.length) dialogQueue.pop()
  activeDialog.value = null
  sequence = 0
  paused = false
}
