/**
 * 会话列表行的预览文本。
 *
 * craft 的 SessionItem 在标题下渲染 previewText（最后一条消息的摘要）——
 * 只有标题的列表在会话变多后几乎无法区分。回答几乎都是 Markdown，
 * 直接截断会把「**以用户目标命名能力」这样的标记原样显示出来，因此要先清洗。
 */

const PREVIEW_MAX_LENGTH = 80

/** 去掉 Markdown 标记，压平空白，截断到一行能显示的长度。 */
export function buildSessionPreview(source: string, maxLength = PREVIEW_MAX_LENGTH): string {
  if (!source) return ''
  return source
    .replace(/```[\s\S]*?```/g, ' ')       // 围栏代码块整体丢弃
    .replace(/`([^`]*)`/g, '$1')            // 行内代码保留内容
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // 链接与图片保留文字
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')     // 标题
    .replace(/^\s{0,3}[-*+]\s+/gm, '')      // 无序列表
    .replace(/^\s{0,3}\d+\.\s+/gm, '')      // 有序列表
    .replace(/^\s{0,3}>\s?/gm, '')          // 引用
    .replace(/(\*\*|__|~~)/g, '')           // 粗体、删除线
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_]/g, '$1$2') // 斜体，避免误伤单词内下划线
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}
