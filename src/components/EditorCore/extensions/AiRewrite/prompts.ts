// AiRewrite 的 prompt 纯逻辑（无 Vue/Pinia 依赖，可独立单测）。

// 内置改写指令。key 对应 UI 动作。里程碑 1 在此扩展续写/翻译等。
export const REWRITE_INSTRUCTIONS = {
  rewrite: '请改写下面这段文字，使其更清晰流畅，保持原意和语言不变。',
  concise: '请精简下面这段文字，去掉冗余，保留全部关键信息，保持原意和语言不变。',
  expand: '请扩写下面这段文字，补充细节使其更充实，保持原意和语言不变。',
  formal: '请把下面这段文字改写得更正式书面，保持原意和语言不变。',
}

export type RewriteAction = keyof typeof REWRITE_INSTRUCTIONS

// 组装改写 prompt：指令 + 原文，并强约束“只输出改写结果本身”。
export function buildRewritePrompt(instruction: string, originalText: string): string {
  return [
    instruction,
    '要求：',
    '1. 直接输出改写后的文字，不要任何前后缀、解释、引号或代码块标记。',
    '2. 不要改变原文的语言（中文保持中文，英文保持英文）。',
    '3. 只处理下面这段文字，不要续写无关内容。',
    '',
    '原文：',
    originalText,
  ].join('\n')
}

// 按动作 key 取指令，未知 key 回退到默认改写。
export function resolveInstruction(actionKey: unknown): string {
  return typeof actionKey === 'string'
    ? REWRITE_INSTRUCTIONS[actionKey as RewriteAction] || REWRITE_INSTRUCTIONS.rewrite
    : REWRITE_INSTRUCTIONS.rewrite
}
