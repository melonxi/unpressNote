import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FEEDBACK_DURATION,
  type FeedbackItem,
  dismissFeedbackItem,
  enqueueFeedback,
  resolveDuration,
  trimFeedback,
  updateFeedbackItem,
} from './feedbackQueue'

function push(
  items: FeedbackItem[],
  draft: Parameters<typeof enqueueFeedback>[1],
  id: string,
  now = 1000,
): FeedbackItem[] {
  return enqueueFeedback(items, draft, { id, now }).items
}

test('resolveDuration 按语气取默认档，错误停留更久', () => {
  assert.equal(resolveDuration({ tone: 'success', message: '已保存' }), FEEDBACK_DURATION.success)
  assert.ok(resolveDuration({ tone: 'error', message: '失败' }) > FEEDBACK_DURATION.success)
})

test('resolveDuration 让带进度或带操作的条目常驻', () => {
  assert.equal(resolveDuration({ tone: 'info', message: '导入中', progress: 0.2 }), 0)
  assert.equal(resolveDuration({ tone: 'info', message: '导入中', progress: null }), 0)
  assert.equal(
    resolveDuration({ tone: 'error', message: '失败', action: { label: '重试', run: () => {} } }),
    0,
  )
})

test('resolveDuration 显式 duration 优先于所有推断', () => {
  const duration = resolveDuration({
    tone: 'error',
    message: '失败',
    action: { label: '重试', run: () => {} },
    duration: 1500,
  })
  assert.equal(duration, 1500)
})

test('重复反馈原地累加计数，不堆出多条', () => {
  let items = push([], { tone: 'error', message: '保存失败' }, 'a', 1000)
  items = push(items, { tone: 'info', message: '正在同步' }, 'b', 1100)
  const result = enqueueFeedback(items, { tone: 'error', message: '保存失败' }, { id: 'c', now: 1200 })

  assert.equal(result.items.length, 2)
  assert.equal(result.deduped, true)
  assert.equal(result.id, 'a', '合并后应复用已有条目的 id')
  assert.equal(result.items[0].id, 'a', '合并不改变位置，避免提示跳动')
  assert.equal(result.items[0].count, 2)
  assert.equal(result.items[0].createdAt, 1200, '合并应重置自动消失计时的起点')
})

test('detail 不同的同语气反馈不合并', () => {
  let items = push([], { tone: 'error', message: '写入失败', detail: 'note-1' }, 'a')
  items = push(items, { tone: 'error', message: '写入失败', detail: 'note-2' }, 'b')
  assert.deepEqual(items.map(item => item.id), ['a', 'b'])
})

test('带操作或带进度的条目按身份区分，不参与合并', () => {
  const action = { label: '重试', run: () => {} }
  let items = push([], { tone: 'error', message: '同步失败', action }, 'a')
  items = push(items, { tone: 'error', message: '同步失败', action }, 'b')
  assert.equal(items.length, 2, '两次重试提示指向不同的操作闭包，必须各自保留')

  let tasks = push([], { tone: 'info', message: '索引中', progress: 0 }, 'x')
  tasks = push(tasks, { tone: 'info', message: '索引中', progress: 0 }, 'y')
  assert.equal(tasks.length, 2)
})

test('溢出时优先淘汰最早的自动消失条目，保住常驻错误', () => {
  const items: FeedbackItem[] = [
    { id: 'err', tone: 'error', message: '失败', duration: 0, count: 1, createdAt: 1 },
    { id: 's1', tone: 'success', message: '一', duration: 2000, count: 1, createdAt: 2 },
    { id: 's2', tone: 'success', message: '二', duration: 2000, count: 1, createdAt: 3 },
    { id: 's3', tone: 'success', message: '三', duration: 2000, count: 1, createdAt: 4 },
    { id: 's4', tone: 'success', message: '四', duration: 2000, count: 1, createdAt: 5 },
  ]
  assert.deepEqual(trimFeedback(items, 4).map(item => item.id), ['err', 's2', 's3', 's4'])
})

test('全是常驻条目时淘汰最早的一条，队列不会无限增长', () => {
  const items: FeedbackItem[] = ['a', 'b', 'c'].map((id, index) => ({
    id,
    tone: 'error',
    message: id,
    duration: 0,
    count: 1,
    createdAt: index,
  }))
  assert.deepEqual(trimFeedback(items, 2).map(item => item.id), ['b', 'c'])
})

test('入队时即执行溢出淘汰', () => {
  let items: FeedbackItem[] = []
  for (let index = 0; index < 6; index += 1) {
    items = push(items, { tone: 'success', message: `第 ${index} 条` }, `id-${index}`)
  }
  assert.deepEqual(items.map(item => item.id), ['id-2', 'id-3', 'id-4', 'id-5'])
})

test('update 只改目标条目，且保留 count 与 createdAt', () => {
  const items = push([], { tone: 'info', message: '导入中', progress: 0 }, 'task')
  const updated = updateFeedbackItem(items, 'task', { progress: 0.5, message: '导入中 50%' })
  assert.equal(updated[0].progress, 0.5)
  assert.equal(updated[0].message, '导入中 50%')
  assert.equal(updated[0].count, 1)
  assert.equal(updated[0].createdAt, items[0].createdAt)
})

test('update 对不存在的 id 是空操作', () => {
  const items = push([], { tone: 'info', message: '导入中' }, 'a')
  assert.deepEqual(updateFeedbackItem(items, 'missing', { message: '改了' }), items)
})

test('dismiss 移除指定条目', () => {
  let items = push([], { tone: 'info', message: '一' }, 'a')
  items = push(items, { tone: 'info', message: '二' }, 'b')
  assert.deepEqual(dismissFeedbackItem(items, 'a').map(item => item.id), ['b'])
})
