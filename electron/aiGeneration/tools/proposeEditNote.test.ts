const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildProposeEditNoteTool,
  normalizeEditArgs,
} = require('./proposeEditNote')

function makeFakeZod() {
  const chain = () => {
    const obj = { min: () => obj, optional: () => obj, describe: () => obj }
    return obj
  }
  return { object: () => ({}), string: chain }
}
const fakeTool = (def) => def

test('normalizeEditArgs 清洗参数但保留正文内部空白', () => {
  const out = normalizeEditArgs({
    targetNoteId: '  note-123  ',
    targetNoteTitle: '  RAG  架构  ',
    originalText: '  第一行\n\n第二行  ',
    newText: '  改后的第一行\n\n改后的第二行  ',
    reason: '  修正结论  ',
  })
  assert.equal(out.targetNoteId, 'note-123')
  assert.equal(out.targetNoteTitle, 'RAG 架构')
  assert.equal(out.originalText, '第一行\n\n第二行')
  assert.equal(out.newText, '改后的第一行\n\n改后的第二行')
  assert.equal(out.reason, '修正结论')
})

test('buildProposeEditNoteTool 校验依赖', () => {
  assert.throws(() => buildProposeEditNoteTool({ z: makeFakeZod() }), /requires a `tool`/)
  assert.throws(() => buildProposeEditNoteTool({ tool: fakeTool }), /requires zod/)
})

test('execute 返回 editNote 提案（含定位原文与展示标题）', async () => {
  const t = buildProposeEditNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out = await t.execute({
    targetNoteId: 'note-abc',
    targetNoteTitle: 'RAG 架构',
    originalText: '旧的结论段落',
    newText: '修订后的结论段落',
    reason: '结论已过时',
  })
  assert.equal(out.status, 'proposed')
  assert.equal(out.proposal.action, 'editNote')
  assert.equal(out.proposal.targetNoteId, 'note-abc')
  assert.equal(out.proposal.title, '编辑《RAG 架构》')
  assert.equal(out.proposal.originalText, '旧的结论段落')
  assert.equal(out.proposal.content, '修订后的结论段落')
  assert.match(out.instruction, /不要声称笔记已经修改/)
})

test('execute 缺参数返回 invalid，并提示先 searchKnowledge', async () => {
  const t = buildProposeEditNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out1 = await t.execute({ targetNoteId: '', originalText: '原文', newText: '新文' })
  assert.equal(out1.status, 'invalid')
  assert.match(out1.instruction, /searchKnowledge/)
  const out2 = await t.execute({ targetNoteId: 'note-x', originalText: '  ', newText: '新文' })
  assert.equal(out2.status, 'invalid')
  const out3 = await t.execute({ targetNoteId: 'note-x', originalText: '原文', newText: '' })
  assert.equal(out3.status, 'invalid')
})

test('execute originalText 与 newText 相同返回 invalid', async () => {
  const t = buildProposeEditNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out = await t.execute({
    targetNoteId: 'note-x',
    originalText: '一样的内容',
    newText: '一样的内容',
  })
  assert.equal(out.status, 'invalid')
  assert.match(out.instruction, /没有实际修改/)
})

test('execute 无标题时用兜底展示文案', async () => {
  const t = buildProposeEditNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out = await t.execute({ targetNoteId: 'note-x', originalText: '原文', newText: '新文' })
  assert.equal(out.proposal.title, '编辑已有笔记')
})

test('execute 超长输入被截断到上限', async () => {
  const t = buildProposeEditNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out = await t.execute({
    targetNoteId: 'note-x',
    originalText: 'a'.repeat(5000),
    newText: 'b'.repeat(30000),
  })
  assert.equal(out.proposal.originalText.length, 4000)
  assert.equal(out.proposal.content.length, 20000)
})

test('execute rejects edit text that was not copied from authorized evidence', async () => {
  const edit = buildProposeEditNoteTool({
    tool: fakeTool,
    z: makeFakeZod(),
    isTargetAuthorized: () => true,
    isOriginalTextAuthorized: (_noteId, originalText) => originalText === 'returned evidence text',
  })
  const result = await edit.execute({
    targetNoteId: 'n1',
    originalText: 'invented text',
    newText: 'replacement',
  })
  assert.equal(result.status, 'invalid')
  assert.match(result.instruction, /不是本次请求.*evidence.*连续原文/)
})
