/**
 * 列表里展示「更新时间」的统一格式。
 *
 * 本年内省略年份（「7月25日」），跨年才补上（「2025年12月3日」）——
 * 侧栏和搜索结果的横向空间都很紧，年份在绝大多数条目上是冗余信息。
 *
 * 原本是 SearchAll.vue 里的局部函数，垃圾箱与收藏夹也要用，抽出来避免出现多份拷贝。
 */
export function formatUpdatedAt(value: string, now: Date = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '最近更新'
  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat('zh-CN', {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: 'short',
    day: 'numeric',
  }).format(date)
}

/**
 * 侧栏用的紧凑日期：`7/22`，跨年才带年份 `2025/12/3`。
 *
 * 侧栏宽度约 270px，`2025年12月3日` 要吃掉三成，标题只剩省略号。
 * 搜索面板不受这个约束，仍用上面的 formatUpdatedAt。
 */
export function formatCompactDate(value: string, now: Date = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const sameYear = date.getFullYear() === now.getFullYear()
  const monthDay = `${date.getMonth() + 1}/${date.getDate()}`
  return sameYear ? monthDay : `${date.getFullYear()}/${monthDay}`
}
