import type { Server as HttpServer } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { createMcpSecurityMiddleware } from './security'
import { createReadNoteHandler } from './tools/readNote'
import { createSearchNotesHandler } from './tools/searchNotes'
import { createProposeCreateNoteHandler } from './tools/proposeCreateNote'

export const MCP_HOST = '127.0.0.1'
type RecordValue = Record<string, unknown>
interface RetrievalService { search(args: unknown): Promise<RecordValue>; read(args: unknown): Promise<RecordValue> }
interface ProposalBridge { enqueue(args: RecordValue): Promise<{ proposalId: string }> }
interface LocalRequest { body?: unknown }
interface LocalResponse { once(event: 'close', listener: () => void): void; headersSent: boolean; writableEnded: boolean; status(code: number): LocalResponse; json(value: RecordValue): unknown }
interface LocalApp { use(handler: unknown): void; post(path: string, handler: (request: LocalRequest, response: LocalResponse) => Promise<void>): void; get(path: string, handler: (request: LocalRequest, response: LocalResponse) => unknown): void; delete(path: string, handler: (request: LocalRequest, response: LocalResponse) => unknown): void; listen(port: number, host: string, listener: () => void): HttpServer }

export function toolResult(value: RecordValue) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: value,
  }
}

function toolError(error: unknown) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: error instanceof Error ? error.message : 'Tool execution failed' }],
  }
}

export function createMcpToolServer({ retrievalService, proposalBridge }: { retrievalService: RetrievalService; proposalBridge: ProposalBridge }) {
  const server = new McpServer({ name: 'unpressnote', version: '0.2.0' })
  const searchNotes = createSearchNotesHandler({ retrievalService })
  const readNote = createReadNoteHandler({ retrievalService })
  const proposeCreateNote = createProposeCreateNoteHandler({ proposalBridge })

  server.registerTool('search_notes', {
    title: 'Search notes',
    description: 'Search the local UnpressNote index. This is read-only and does not call a cloud language model.',
    inputSchema: {
      query: z.string().min(1).max(500),
      limit: z.number().int().min(1).max(10).optional(),
      noteId: z.string().min(1).max(200).optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async (args) => {
    try { return toolResult(await searchNotes(args)) } catch (error) { return toolError(error) }
  })

  server.registerTool('read_note', {
    title: 'Read indexed note',
    description: 'Read one indexed note with bounded, cursor-based pagination. Use a noteId returned by search_notes.',
    inputSchema: {
      noteId: z.string().min(1).max(200),
      cursor: z.string().min(1).max(2000).optional(),
      maxChars: z.number().int().min(1000).max(6000).optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async (args) => {
    try { return toolResult(await readNote(args)) } catch (error) { return toolError(error) }
  })

  server.registerTool('propose_create_note', {
    title: 'Propose creating a note',
    description: 'Queue a Markdown note draft for review in UnpressNote. This never creates a note without user approval.',
    inputSchema: {
      title: z.string().min(1).max(100),
      content: z.string().min(1).max(20000),
      reason: z.string().max(300).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args) => {
    try { return toolResult(await proposeCreateNote(args)) } catch (error) { return toolError(error) }
  })

  return server
}

export function createMcpHttpServer({
  port,
  token,
  retrievalService,
  proposalBridge,
  host = MCP_HOST,
  allowEphemeralPort = false,
}: { port?: unknown; token?: unknown; retrievalService?: RetrievalService; proposalBridge?: ProposalBridge; host?: string; allowEphemeralPort?: boolean } = {}) {
  if (host !== MCP_HOST) throw new Error('MCP server may only bind to 127.0.0.1')
  if (!retrievalService || !proposalBridge) throw new Error('MCP server requires retrieval and proposal dependencies')
  const requiredRetrievalService = retrievalService
  const requiredProposalBridge = proposalBridge
  const normalizedPort = Number(port)
  if ((!allowEphemeralPort || normalizedPort !== 0) && (!Number.isInteger(normalizedPort) || normalizedPort < 1024 || normalizedPort > 65535)) {
    throw new Error('MCP port must be between 1024 and 65535')
  }
  if (!token) throw new Error('MCP bearer token is required')

  const app = createMcpExpressApp({ host, allowedHosts: ['127.0.0.1', 'localhost'] }) as unknown as LocalApp
  const activeTransports = new Set<StreamableHTTPServerTransport>()
  let httpServer: HttpServer | null = null
  let boundPort: number | null = null

  app.use(createMcpSecurityMiddleware({ token, port: normalizedPort }))
  app.post('/mcp', async (req, res) => {
    const mcpServer = createMcpToolServer({ retrievalService: requiredRetrievalService, proposalBridge: requiredProposalBridge })
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    activeTransports.add(transport)
    let cleanedUp = false
    const cleanup = () => {
      if (cleanedUp) return
      cleanedUp = true
      activeTransports.delete(transport)
      transport.close().catch?.(() => {})
      mcpServer.close().catch?.(() => {})
    }
    res.once('close', cleanup)
    try {
      await mcpServer.connect(transport)
      await transport.handleRequest(req as never, res as never, req.body)
    } catch (_error) {
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null })
      }
    } finally {
      if (res.writableEnded) cleanup()
    }
  })
  app.get('/mcp', (_req, res) => res.status(405).json({
    jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null,
  }))
  app.delete('/mcp', (_req, res) => res.status(405).json({
    jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null,
  }))

  return {
    async start() {
      if (httpServer) return { host, port: boundPort }
      await new Promise<void>((resolve, reject) => {
        const candidate = app.listen(normalizedPort, host, () => {
          httpServer = candidate
          const address = candidate.address()
          boundPort = address && typeof address !== 'string' ? address.port : normalizedPort
          resolve()
        })
        candidate.once('error', reject)
      })
      return { host, port: boundPort }
    },
    async stop() {
      for (const transport of activeTransports) await transport.close().catch(() => {})
      activeTransports.clear()
      if (httpServer) {
        const server = httpServer
        httpServer = null
        boundPort = null
        await new Promise<void>((resolve) => server.close(() => resolve()))
      }
    },
    getStatus: () => ({ running: Boolean(httpServer), host, port: boundPort }),
  }
}
