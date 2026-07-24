import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { AiRewriteSession } from './session'

import { diffWords } from './diffWords'

// 把改写会话的 word-level diff 渲染成 ProseMirror 装饰（不改文档内容）。
//
// reviewing 阶段，原文仍占据 [from, to]。遍历 diff 段：
//   - keep：原文中的字符，不装饰（正常显示）
//   - del：原文中将被删除的字符 -> inline 装饰加删除线样式，游标沿原文前进
//   - ins：改写新增的字符（原文中不存在）-> widget 在当前位置插入绿色预览 span，
//          游标不前进（不占原文坐标）
//
// 这样用户能就地看到“删掉红色、加入绿色”的预览，接受后才真正替换。
export function buildDiffDecorations(doc: ProseMirrorNode, session: AiRewriteSession): DecorationSet {
  const { from, to, originalText, generatedText } = session
  if (from == null || to == null) return DecorationSet.empty

  const segments = diffWords(originalText, generatedText)
  const decorations: Decoration[] = []
  let pos = from

  for (const seg of segments) {
    if (seg.type === 'keep') {
      pos += seg.text.length
    } else if (seg.type === 'del') {
      const end = pos + seg.text.length
      decorations.push(
        Decoration.inline(pos, end, { class: 'ai-rewrite-del' }),
      )
      pos = end
    } else if (seg.type === 'ins') {
      // widget：插入的新文本不在原文坐标里，用 DOM 节点在 pos 处预览。
      const text = seg.text
      decorations.push(
        Decoration.widget(
          pos,
          () => {
            const span = document.createElement('span')
            span.className = 'ai-rewrite-ins'
            span.textContent = text
            return span
          },
          // side: 1 让 widget 排在同位置原文之后；key 保证同内容复用、不同内容重建。
          { side: 1, key: `ai-ins-${pos}-${text}` },
        ),
      )
    }
  }

  // 防御：若 pos 超出文档大小（不应发生），返回空避免抛错。
  if (pos > doc.content.size) return DecorationSet.empty

  return DecorationSet.create(doc, decorations)
}
