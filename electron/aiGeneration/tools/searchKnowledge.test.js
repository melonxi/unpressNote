const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
const { buildSearchKnowledgeTool } = require('./searchKnowledge')
const { createEvidenceLedger } = require('./evidenceLedger')

function passthroughTool(definition) { return definition }

test('searchKnowledge leaves repair decisions to the caller after one retrieval', async () => {
  let retrievalCalls = 0
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    session: createEvidenceLedger({ question: '未知配置是什么？' }),
    ragVector: {
      lastRetrievalTrace: null,
      async performRAG() { retrievalCalls += 1; return [] },
    },
    getHistory: () => [],
    generate: async () => ({ text: JSON.stringify({
      label: 'query_mismatch', confidence: 0.7, missingAspects: [], followUpQueries: ['retry'],
    }) }),
    standaloneQuery: async ({ question }) => ({ rewritten: question }),
    expandQuery: async ({ question }) => ({ queries: [question] }),
    toEvidenceList: () => [],
  })
  const result = await tool.execute({ query: '未知配置是什么？' })

  assert.equal(retrievalCalls, 1)
  assert.equal(result.attempt.toolName, 'searchKnowledge')
  assert.equal(result.evidenceState.status, 'no_evidence')
})
