import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSessionPreview } from './sessionPreview'

test('去掉粗体标记，不把 ** 显示给用户', () => {
  assert.equal(
    buildSessionPreview('最值得保留的三个原则是：1. **以用户目标命名能力**'),
    // 「1.」在行中不是列表标记，保留它是对的 —— 否则「第 1. 条」这类句中文字也会被吃掉。
    '最值得保留的三个原则是：1. 以用户目标命名能力',
  )
})

test('去掉标题、列表与引用前缀', () => {
  assert.equal(buildSessionPreview('## 小结\n- 第一条\n- 第二条'), '小结 第一条 第二条')
  assert.equal(buildSessionPreview('1. 第一条\n2. 第二条'), '第一条 第二条')
  assert.equal(buildSessionPreview('> 引用了一句话'), '引用了一句话')
})

test('围栏代码块整体丢弃，行内代码保留内容', () => {
  assert.equal(buildSessionPreview('看这段\n```ts\nconst a = 1\n```\n就够了'), '看这段 就够了')
  assert.equal(buildSessionPreview('调用 `getContext` 即可'), '调用 getContext 即可')
})

test('链接与图片只保留文字', () => {
  assert.equal(buildSessionPreview('见 [产品原则](https://example.com/a)'), '见 产品原则')
  assert.equal(buildSessionPreview('![截图](./a.png) 如上'), '截图 如上')
})

test('压平换行与连续空白', () => {
  assert.equal(buildSessionPreview('第一行\n\n   第二行'), '第一行 第二行')
})

test('按长度截断', () => {
  assert.equal(buildSessionPreview('一'.repeat(200)).length, 80)
  assert.equal(buildSessionPreview('一'.repeat(200), 10).length, 10)
})

test('空输入返回空串，不渲染占位', () => {
  assert.equal(buildSessionPreview(''), '')
})

test('不误伤词中下划线（snake_case 保持原样）', () => {
  assert.equal(buildSessionPreview('字段名是 user_message_bubble'), '字段名是 user_message_bubble')
})
