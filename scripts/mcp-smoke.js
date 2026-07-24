const assert = require('node:assert/strict')
const net = require('node:net')

const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')

const { createMcpHttpServer } = require('../electron/mcp/server')

async function findFreePort() {
  const probe = net.createServer()
  await new Promise((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', resolve)
  })
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  return port
}

async function main() {
  const port = await findFreePort()
  const token = 'mcp-smoke-token'
  const retrievalService = {
    async search({ query }) {
      return { status: 'ok', query, count: 1, results: [{ noteId: 'note-1', content: 'smoke evidence' }] }
    },
    async read({ noteId }) {
      return { status: 'ok', noteId, count: 1, evidence: [{ content: 'smoke evidence' }] }
    },
  }
  const proposalBridge = {
    async enqueue() { return { proposalId: 'smoke-proposal' } },
  }
  const server = createMcpHttpServer({ port, token, retrievalService, proposalBridge })
  const client = new Client({ name: 'unpressnote-smoke', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${port}/mcp`),
    { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
  )

  try {
    await server.start()
    await client.connect(transport)
    const tools = await client.listTools()
    assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
      'propose_create_note', 'read_note', 'search_notes',
    ])
    const result = await client.callTool({ name: 'search_notes', arguments: { query: 'smoke' } })
    assert.equal(result.structuredContent.status, 'ok')
    console.log(`MCP smoke passed on 127.0.0.1:${port}: 3 tools, search_notes ok`)
  } finally {
    await client.close().catch(() => {})
    await server.stop()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
