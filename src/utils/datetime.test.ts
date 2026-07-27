import assert from 'node:assert/strict'
import test from 'node:test'
import { formatCompactDate, formatUpdatedAt } from './datetime'

const now = new Date('2026-07-25T12:00:00.000Z')

test('本年内的日期省略年份', () => {
  const formatted = formatUpdatedAt('2026-07-20T08:00:00.000Z', now)
  assert.ok(!formatted.includes('2026'), `本年内不该出现年份：${formatted}`)
  assert.match(formatted, /7.*20/)
})

test('跨年的日期补上年份', () => {
  const formatted = formatUpdatedAt('2025-12-03T08:00:00.000Z', now)
  assert.ok(formatted.includes('2025'), `跨年应带年份：${formatted}`)
})

test('非法时间串回落到占位文案，不渲染 Invalid Date', () => {
  assert.equal(formatUpdatedAt('', now), '最近更新')
  assert.equal(formatUpdatedAt('not-a-date', now), '最近更新')
})

test('紧凑日期本年内只有月日，跨年才补年份', () => {
  // 用带时区偏移的写法固定本地日期，避免 UTC 午夜前后跨日导致断言随机漂移。
  assert.equal(formatCompactDate('2026-07-22T12:00:00+08:00', now), '7/22')
  assert.equal(formatCompactDate('2025-12-03T12:00:00+08:00', now), '2025/12/3')
})

test('紧凑日期比完整写法明显更短', () => {
  const value = '2025-12-03T12:00:00+08:00'
  assert.ok(
    formatCompactDate(value, now).length < formatUpdatedAt(value, now).length,
    '紧凑格式必须更短，否则侧栏标题还是会被挤掉',
  )
})

test('紧凑日期遇到非法时间串返回空串，行内不留占位', () => {
  assert.equal(formatCompactDate('not-a-date', now), '')
})
