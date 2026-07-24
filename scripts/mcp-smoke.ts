import assert from 'node:assert/strict'
import net from 'node:net'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

import { createMcpHttpServer } from '../electron/mcp/server'

async function findFreePort(): Promise<number> {
  const probe = net.createServer()
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', resolve)
  })
  const address = probe.address()
  if (!address || typeof address === 'string') throw new Error('free-port probe returned an invalid address')
  const port = address.port
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  return port
}

async function main() {
  const port = await findFreePort()
  const token = 'mcp-smoke-token'
  const retrievalService = {
    async search({ query }: { query: string }) {
      return { status: 'ok', query, count: 1, results: [{ noteId: 'note-1', content: 'smoke evidence' }] }
    },
    async read({ noteId }: { noteId: string }) {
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
    const structured = result.structuredContent
    assert.ok(structured && typeof structured === 'object')
    assert.equal((structured as { status?: unknown }).status, 'ok')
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
