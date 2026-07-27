const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildProposeAppendToNoteTool,
  normalizeAppendArgs,
} = require('./proposeAppendToNote')

function makeFakeZod() {
  const chain = () => {
    const obj = { min: () => obj, optional: () => obj, describe: () => obj }
    return obj
  }
  return { object: () => ({}), string: chain }
}
const fakeTool = (def) => def

test('normalizeAppendArgs 清洗并保留 targetNoteId', () => {
  const out = normalizeAppendArgs({
    targetNoteId: '  note-123  ',
    targetNoteTitle: '  RAG  架构  ',
    content: '  补充内容  ',
    reason: '  用户要求  ',
  })
  assert.equal(out.targetNoteId, 'note-123')
  assert.equal(out.targetNoteTitle, 'RAG 架构')
  assert.equal(out.content, '补充内容')
  assert.equal(out.reason, '用户要求')
})

test('buildProposeAppendToNoteTool 校验依赖', () => {
  assert.throws(() => buildProposeAppendToNoteTool({ z: makeFakeZod() }), /requires a `tool`/)
  assert.throws(() => buildProposeAppendToNoteTool({ tool: fakeTool }), /requires zod/)
})

test('execute 返回 appendToNote 提案（含 targetNoteId 与展示标题）', async () => {
  const t = buildProposeAppendToNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out = await t.execute({
    targetNoteId: 'note-abc',
    targetNoteTitle: 'RAG 架构',
    content: '## 补充\n新的段落',
    reason: '用户要求补充',
  })
  assert.equal(out.status, 'proposed')
  assert.equal(out.proposal.action, 'appendToNote')
  assert.equal(out.proposal.targetNoteId, 'note-abc')
  assert.equal(out.proposal.title, '追加到《RAG 架构》')
  assert.match(out.proposal.content, /新的段落/)
  assert.match(out.instruction, /不要声称内容已经追加/)
})

test('execute 缺 targetNoteId 或 content 返回 invalid，并提示先 searchKnowledge', async () => {
  const t = buildProposeAppendToNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out1 = await t.execute({ targetNoteId: '', content: '正文' })
  assert.equal(out1.status, 'invalid')
  assert.match(out1.instruction, /searchKnowledge/)
  const out2 = await t.execute({ targetNoteId: 'note-x', content: '  ' })
  assert.equal(out2.status, 'invalid')
})

test('execute 无标题时用兜底展示文案', async () => {
  const t = buildProposeAppendToNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out = await t.execute({ targetNoteId: 'note-x', content: '内容' })
  assert.equal(out.proposal.title, '追加到已有笔记')
})

test('execute rejects a target note that was not authorized by this request', async () => {
  const append = buildProposeAppendToNoteTool({
    tool: fakeTool,
    z: makeFakeZod(),
    isTargetAuthorized: (noteId) => noteId === 'allowed',
  })
  const result = await append.execute({
    targetNoteId: 'forged',
    content: 'content',
  })
  assert.equal(result.status, 'invalid')
  assert.match(result.instruction, /未由本次请求.*授权|不在当前请求作用域/)
})
