import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'

import {
  emptySession,
  startSession,
  appendGenerated,
  finishStreaming,
  failSession,
  resetSession,
  isActive,
  isReviewing,
} from './session.js'
import { buildDiffDecorations } from './diff.js'

export const aiRewritePluginKey = new PluginKey('aiRewrite')

// meta 动作类型，通过 transaction.setMeta(aiRewritePluginKey, {...}) 驱动状态机。
const ACTION = {
  START: 'start',
  APPEND: 'append',
  FINISH: 'finish',
  FAIL: 'fail',
  RESET: 'reset',
}

function applyAction(session, action) {
  switch (action.type) {
    case ACTION.START:
      return startSession(action.from, action.to, action.originalText)
    case ACTION.APPEND:
      return appendGenerated(session, action.text)
    case ACTION.FINISH:
      return finishStreaming(session, action.text)
    case ACTION.FAIL:
      return failSession(session, action.message)
    case ACTION.RESET:
      return resetSession()
    default:
      return session
  }
}

// 从当前编辑器状态读取会话（供 UI / 命令查询）。
export function getAiRewriteSession(state) {
  return aiRewritePluginKey.getState(state) ?? emptySession()
}

export const AiRewrite = Extension.create({
  name: 'aiRewrite',

  addOptions() {
    return {
      // 注入的 LLM 改写调用：async ({ text, signal, onToken }) => finalText
      // 由 EditorCore 通过 configure 注入（复用 aiStore），扩展本身不依赖具体实现。
      generateRewrite: null,
      // 改写会话状态变化时的回调，供 UI（浮层/toast）响应。收到最新 session。
      onSessionChange: null,
    }
  },

  addCommands() {
    return {
      // 锁定当前选区、进入 streaming。若已有活跃会话或选区为空则拒绝。
      startAiRewrite: () => ({ state, dispatch }) => {
        const session = getAiRewriteSession(state)
        if (isActive(session)) return false
        const { from, to } = state.selection
        if (from === to) return false
        const originalText = state.doc.textBetween(from, to, '\n')
        if (!originalText.trim()) return false
        if (dispatch) {
          dispatch(
            state.tr.setMeta(aiRewritePluginKey, {
              type: ACTION.START,
              from,
              to,
              originalText,
            }),
          )
        }
        return true
      },

      // 流式追加改写文本（reviewing 前）。
      updateAiRewriteText: (text) => ({ state, dispatch }) => {
        if (dispatch) {
          dispatch(state.tr.setMeta(aiRewritePluginKey, { type: ACTION.APPEND, text }))
        }
        return true
      },

      // 流式结束，进入 reviewing 展示 diff。
      finishAiRewrite: (text) => ({ state, dispatch }) => {
        if (dispatch) {
          dispatch(state.tr.setMeta(aiRewritePluginKey, { type: ACTION.FINISH, text }))
        }
        return true
      },

      // 记录失败并复位。
      failAiRewrite: (message) => ({ state, dispatch }) => {
        if (dispatch) {
          dispatch(state.tr.setMeta(aiRewritePluginKey, { type: ACTION.FAIL, message }))
        }
        return true
      },

      // Accept：用单个事务把原选区替换为改写文本（可一次 Ctrl+Z 撤销），并复位会话。
      applyAiRewrite: () => ({ state, dispatch }) => {
        const session = getAiRewriteSession(state)
        if (!isReviewing(session)) return false
        if (dispatch) {
          const tr = state.tr
          // 用 mapping 后的最新范围替换，避免 reviewing 期间文档被别处改动导致错位。
          const from = session.from
          const to = session.to
          tr.insertText(session.generatedText, from, to)
          tr.setMeta(aiRewritePluginKey, { type: ACTION.RESET })
          dispatch(tr)
        }
        return true
      },

      // Reject：仅复位会话、清除 diff，不动文档。
      cancelAiRewrite: () => ({ state, dispatch }) => {
        const session = getAiRewriteSession(state)
        if (!isActive(session)) return false
        if (dispatch) {
          dispatch(state.tr.setMeta(aiRewritePluginKey, { type: ACTION.RESET }))
        }
        return true
      },
    }
  },

  addProseMirrorPlugins() {
    const extension = this
    return [
      new Plugin({
        key: aiRewritePluginKey,

        state: {
          init() {
            return emptySession()
          },
          apply(tr, session) {
            // 先按文档变化重映射选区范围，保证 reviewing 期间外部编辑不错位。
            let next = session
            if (session.from != null && session.to != null && tr.docChanged) {
              next = {
                ...session,
                from: tr.mapping.map(session.from),
                to: tr.mapping.map(session.to),
              }
            }
            const action = tr.getMeta(aiRewritePluginKey)
            if (action) {
              next = applyAction(next, action)
            }
            return next
          },
        },

        view() {
          return {
            update(view, prevState) {
              const prev = aiRewritePluginKey.getState(prevState)
              const curr = aiRewritePluginKey.getState(view.state)
              if (prev !== curr && typeof extension.options.onSessionChange === 'function') {
                extension.options.onSessionChange(curr, view)
              }
            },
          }
        },

        props: {
          // reviewing 阶段渲染 word-level diff 预览（不改文档，仅装饰）。
          decorations(state) {
            const session = getAiRewriteSession(state)
            if (!isReviewing(session)) return null
            return buildDiffDecorations(state.doc, session)
          },
        },
      }),
    ]
  },
})
