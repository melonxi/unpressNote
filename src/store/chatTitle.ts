/**
 * 会话标题的清洗与裁剪。
 *
 * 提示词里写「不超过 18 个字、不要引号」并不可靠：模型经常回「标题：xxx」、
 * 裹一层引号、末尾带句号，字数也常常超。约束必须落在代码里，所以这两个纯函数
 * 独立成文件、单独测试。
 */

export const TITLE_MAX_CHARS = 18
export const TITLE_SOURCE_MAX_CHARS = 400

export function normalizeTitle(raw: string, maxChars = TITLE_MAX_CHARS): string {
  const cleaned = String(raw || '')
    .replace(/^\s*(标题|title)\s*[:：]\s*/i, '')
    .replace(/^[「『"'“”‘’《【[(]+/, '')
    .replace(/[」』"'“”‘’》】\])]+$/, '')
    .replace(/[。.!！?？；;,，、\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > maxChars ? cleaned.slice(0, maxChars) : cleaned
}

export function truncateForTitle(text: string, maxChars = TITLE_SOURCE_MAX_CHARS): string {
  const compact = String(text || '').replace(/\s+/g, ' ').trim()
  return compact.length > maxChars ? `${compact.slice(0, maxChars)}…` : compact
}
