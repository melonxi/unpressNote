const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')

const { buildAssessEvidenceTool } = require('./assessEvidence')
const { createEvidenceLedger } = require('./evidenceLedger')

function passthroughTool(definition) { return definition }

test('assessEvidence is read-only and uses cached automatic assessment', async () => {
  const ledger = createEvidenceLedger({ question: '笔记里有 foo 吗？' })
  const initialVersion = ledger.sessionVersion
  const tool = buildAssessEvidenceTool({ tool: passthroughTool, z, session: ledger })
  const result = await tool.execute({})

  assert.equal(result.status, 'ok')
  assert.equal(result.evidenceState.status, 'no_evidence')
  assert.equal(ledger.sessionVersion, initialVersion)
  assert.equal(ledger.getSnapshot().attempts.length, 0)
  assert.equal(ledger.citationCount, 0)
})
