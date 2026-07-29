const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')

const { buildKeywordSearchNotesTool } = require('./keywordSearchNotes')
const { createCorpusAccessSession } = require('./corpusAccessSession')

const passthroughTool = (definition) => definition

function makeEvidence(results) {
  return results.map(([doc, score], index) => ({
    citationId: index + 1,
    noteId: doc.metadata.noteId,
    source: doc.metadata.source,
    chunkId: doc.metadata.chunkId,
    preview: doc.pageContent,
    content: doc.pageContent,
    score,
  }))
}

test('keywordSearchNotes returns exact lexical evidence and supports explicit legacy budget enforcement', async () => {
  const calls = []
  const session = createCorpusAccessSession({ maxFollowUps: 1, budgetEnforcement: 'enforce' })
  const tool = buildKeywordSearchNotesTool({
    tool: passthroughTool,
    z,
    session,
    ragVector: {
      async performKeywordRAG(terms, k, noteId, options) {
        calls.push({ terms, k, noteId, options })
        return [[{
          pageContent: 'usage_ratio = estimate_messages_tokens(messages) / prompt_budget',
          metadata: { noteId: 'n1', source: '01_项目/旅行Agent/plan.md', chunkId: 'c1' },
        }, 4.2]]
      },
    },
    toEvidenceList: makeEvidence,
  })

  const result = await tool.execute({ terms: 'usage_ratio prompt_budget', pathPrefix: '01_项目/旅行Agent/' })
  assert.equal(result.status, 'evidence_found')
  assert.equal(result.evidence[0].citationId, 1)
  assert.equal(result.evidence[0].noteId, 'n1')
  assert.equal(calls[0].k, 8)
  assert.deepEqual(calls[0].options, { pathPrefix: '01_项目/旅行Agent/', maxPerNote: 2 })

  await tool.execute({ terms: 'second query' })
  const blocked = await tool.execute({ terms: 'third query' })
  assert.equal(blocked.status, 'budget_exceeded')
})

test('keywordSearchNotes fails closed when the keyword index errors', async () => {
  const tool = buildKeywordSearchNotesTool({
    tool: passthroughTool,
    z,
    session: createCorpusAccessSession(),
    ragVector: { async performKeywordRAG() { throw new Error('index unavailable') } },
    toEvidenceList: makeEvidence,
  })
  const result = await tool.execute({ terms: 'missing' })
  assert.equal(result.status, 'error')
  assert.deepEqual(result.evidence, [])
  assert.match(result.instruction, /不要猜测/)
})
