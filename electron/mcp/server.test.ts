const assert = require('node:assert/strict')
const test = require('node:test')

const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js')
const { createMcpToolServer } = require('./server')

async function connectedPair(overrides = {}) {
  const calls = []
  const retrievalService = {
    async search(args) { calls.push(['search', args]); return { status: 'ok', results: [{ noteId: 'n1' }] } },
    async read(args) { calls.push(['read', args]); return { status: 'ok', evidence: [{ content: 'body' }] } },
    ...overrides.retrievalService,
  }
  const proposalBridge = {
    async enqueue(args) { calls.push(['proposal', args]); return { proposalId: 'p1' } },
    ...overrides.proposalBridge,
  }
  const server = createMcpToolServer({ retrievalService, proposalBridge })
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  return { calls, client, server }
}

test('lists exactly the three bounded portfolio tools', async () => {
  const { client, server } = await connectedPair()
  try {
    const result = await client.listTools()
    assert.deepEqual(result.tools.map((tool) => tool.name).sort(), [
      'propose_create_note', 'read_note', 'search_notes',
    ])
  } finally {
    await client.close()
    await server.close()
  }
})

test('calls search and read through shared retrieval service', async () => {
  const { calls, client, server } = await connectedPair()
  try {
    const search = await client.callTool({ name: 'search_notes', arguments: { query: 'topic', limit: 3 } })
    const read = await client.callTool({ name: 'read_note', arguments: { noteId: 'n1', maxChars: 1000 } })
    assert.equal(search.structuredContent.status, 'ok')
    assert.equal(read.structuredContent.status, 'ok')
    assert.deepEqual(calls.slice(0, 2), [
      ['search', { query: 'topic', limit: 3 }],
      ['read', { noteId: 'n1', maxChars: 1000 }],
    ])
  } finally {
    await client.close()
    await server.close()
  }
})

test('propose_create_note queues review and never writes a note directly', async () => {
  const { calls, client, server } = await connectedPair()
  try {
    const result = await client.callTool({
      name: 'propose_create_note',
      arguments: { title: 'Draft', content: '# Body', reason: 'Keep it' },
    })
    assert.equal(result.structuredContent.status, 'queued_for_review')
    assert.equal(calls[0][0], 'proposal')
    assert.equal(calls[0][1].action, 'createNote')
    assert.equal(calls[0][1].source, 'mcp')
  } finally {
    await client.close()
    await server.close()
  }
})
