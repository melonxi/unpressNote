import assert from 'node:assert/strict'
import test, { afterEach, beforeEach, mock } from 'node:test'
import { FEEDBACK_DURATION } from './feedbackQueue'
import {
  acceptActiveDialog,
  activeDialog,
  cancelActiveDialog,
  confirm,
  feedbackItems,
  prompt,
  resetFeedbackForTest,
  toast,
} from './index'

beforeEach(() => {
  resetFeedbackForTest()
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
})

afterEach(() => {
  mock.timers.reset()
  resetFeedbackForTest()
})

test('提示到期自动消失', () => {
  toast.success('已保存')
  assert.equal(feedbackItems.value.length, 1)

  mock.timers.tick(FEEDBACK_DURATION.success - 1)
  assert.equal(feedbackItems.value.length, 1)

  mock.timers.tick(2)
  assert.equal(feedbackItems.value.length, 0)
})

test('带重试操作的提示常驻，不会在用户点击前消失', () => {
  toast.error('同步失败', { action: { label: '重试', run: () => {} } })
  mock.timers.tick(60_000)
  assert.equal(feedbackItems.value.length, 1)
})

test('重复提示合并计数并重新起表', () => {
  toast.warning('网络不稳定')
  mock.timers.tick(FEEDBACK_DURATION.warning - 500)
  toast.warning('网络不稳定')

  assert.equal(feedbackItems.value.length, 1)
  assert.equal(feedbackItems.value[0].count, 2)

  mock.timers.tick(FEEDBACK_DURATION.warning - 1)
  assert.equal(feedbackItems.value.length, 1, '合并后应从头计时')
  mock.timers.tick(2)
  assert.equal(feedbackItems.value.length, 0)
})

test('悬停暂停期间不消失，恢复后接着剩余时间走完', () => {
  toast.success('已保存')
  mock.timers.tick(1000)

  toast.pauseTimers()
  mock.timers.tick(100_000)
  assert.equal(feedbackItems.value.length, 1)

  toast.resumeTimers()
  mock.timers.tick(FEEDBACK_DURATION.success - 1000 - 1)
  assert.equal(feedbackItems.value.length, 1)
  mock.timers.tick(2)
  assert.equal(feedbackItems.value.length, 0)
})

test('溢出淘汰会同时清掉被淘汰条目的计时器', () => {
  for (let index = 0; index < 5; index += 1) toast.info(`第 ${index} 条`)
  const survivorIds = feedbackItems.value.map(item => item.id)
  assert.equal(survivorIds.length, 4)

  // 被淘汰的第 0 条若留着计时器，到期回调会误删一个仍在展示的条目。
  mock.timers.tick(FEEDBACK_DURATION.info - 1)
  assert.deepEqual(feedbackItems.value.map(item => item.id), survivorIds)
})

test('长任务原地转为成功态并随后消失', () => {
  const task = toast.task('导入中')
  assert.equal(feedbackItems.value[0].progress, null, '不确定进度用 null 表示')

  task.update({ progress: 0.5, message: '导入中 50%' })
  assert.equal(feedbackItems.value[0].progress, 0.5)
  mock.timers.tick(60_000)
  assert.equal(feedbackItems.value.length, 1, '长任务进行中不应自动消失')

  task.succeed('导入完成')
  assert.equal(feedbackItems.value.length, 1, '应原地转换，而不是新开一条')
  assert.equal(feedbackItems.value[0].tone, 'success')
  assert.equal(feedbackItems.value[0].progress, undefined)

  mock.timers.tick(FEEDBACK_DURATION.success + 1)
  assert.equal(feedbackItems.value.length, 0)
})

test('长任务失败可挂重试操作且保持常驻', () => {
  const task = toast.task('索引中')
  task.fail('索引失败', { detail: 'ENOSPC', action: { label: '重试', run: () => {} } })

  assert.equal(feedbackItems.value[0].tone, 'error')
  assert.equal(feedbackItems.value[0].detail, 'ENOSPC')
  mock.timers.tick(60_000)
  assert.equal(feedbackItems.value.length, 1)
})

test('用户已关掉的长任务提示不会被结果复活', () => {
  const task = toast.task('导入中')
  task.dismiss()
  task.succeed('导入完成')
  assert.equal(feedbackItems.value.length, 0)
})

test('confirm 取消走 resolve(false)，不再抛 cancel', async () => {
  const pending = confirm({ title: '清空垃圾箱' })
  assert.equal(activeDialog.value?.kind, 'confirm')
  cancelActiveDialog()
  assert.equal(await pending, false)
  assert.equal(activeDialog.value, null)
})

test('confirm 串行排队，同一时刻只渲染一个', async () => {
  const first = confirm({ title: '第一个' })
  const second = confirm({ title: '第二个' })

  assert.equal(activeDialog.value?.options.title, '第一个')
  acceptActiveDialog()
  assert.equal(await first, true)

  assert.equal(activeDialog.value?.options.title, '第二个', '前一个结算后应自动接上下一个')
  cancelActiveDialog()
  assert.equal(await second, false)
  assert.equal(activeDialog.value, null)
})

test('prompt 确认返回输入值，取消返回 null', async () => {
  const accepted = prompt({ title: '重命名', value: '旧标题' })
  acceptActiveDialog('新标题')
  assert.equal(await accepted, '新标题')

  const cancelled = prompt({ title: '重命名' })
  cancelActiveDialog()
  assert.equal(await cancelled, null)
})

test('结算无待决对话框时是空操作', () => {
  assert.doesNotThrow(() => {
    acceptActiveDialog()
    cancelActiveDialog()
  })
})
