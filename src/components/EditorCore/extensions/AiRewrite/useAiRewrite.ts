import { useAIStore } from '@/store/aiChatStore'
import type { Editor } from '@tiptap/core'

import { getAiRewriteSession } from './AiRewrite'
import { isReviewing, type AiRewriteSession } from './session'
import { buildRewritePrompt, resolveInstruction, REWRITE_INSTRUCTIONS } from './prompts'

// 连接 aiStore（LLM 调用）与 AiRewrite 扩展命令的组合式函数。
//
// 扩展本身是纯 ProseMirror，不依赖 Pinia；这一层在 Vue 组件侧把两者接起来：
//   取选区 -> startAiRewrite -> 流式 singleTurnConversation -> updateAiRewriteText
//   -> finishAiRewrite（进入 reviewing 展示 diff）
//
// 各改写动作只是 prompt 不同（改写/续写/翻译…），共用这一条链路，为里程碑 1 复用。

export type AiRewriteRunResult = AiRewriteSession & {
  noChange?: true
  finalText?: string
}

export function useAiRewrite() {
  const aiStore = useAIStore()

  // 对当前编辑器选区执行一次改写。actionKey 决定用哪条指令。
  async function runRewrite(
    editor: Editor | null | undefined,
    actionKey = 'rewrite',
  ): Promise<AiRewriteRunResult | undefined> {
    if (!editor) return

    // 1. 锁定选区、进入 streaming。startAiRewrite 内部校验选区非空。
    const started = editor.commands.startAiRewrite()
    if (!started) return

    // 从 plugin 状态取刚锁定的原文（startAiRewrite 已写入）。
    const current = getAiRewriteSession(editor.state)
    const originalText = current.originalText
    const instruction = resolveInstruction(actionKey)
    const prompt = buildRewritePrompt(instruction, originalText)

    // 2. 流式生成，逐块喂给扩展预览。
    let accumulated = ''
    try {
      const result = await aiStore.singleTurnConversation(
        prompt,
        (chunk) => {
          accumulated += chunk
          editor.commands.updateAiRewriteText(accumulated.trim())
        },
      )
      // 流式回调可能不触发（部分推理模型仅在最终返回全文），兜底用 result.response。
      const finalText = accumulated.trim() || String(result?.response ?? '').trim()
      // 3. 流式结束，进入 reviewing 展示 diff。若结果为空或与原文相同，状态机会静默回 idle。
      editor.commands.finishAiRewrite(finalText)
      const after = getAiRewriteSession(editor.state)
      // 未进入 reviewing = 无实际改动，标记给调用方以便 UI 明确提示而非无声消失。
      if (!isReviewing(after)) {
        return { ...after, noChange: true, finalText }
      }
      return after
    } catch (error) {
      const message = error instanceof Error ? error.message : '改写失败'
      editor.commands.failAiRewrite(message)
      throw error
    }
  }

  return {
    runRewrite,
    REWRITE_INSTRUCTIONS,
  }
}
