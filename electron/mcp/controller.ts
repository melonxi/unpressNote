import { createMcpHttpServer } from './server'

interface PublicConfig { enabled: boolean; port: number; hasToken: boolean }
interface ConfigStore { getPublicConfig(): PublicConfig; getToken(): string | null; ensureToken(): string; rotateToken(): string; setEnabled(value: boolean): unknown; setPort(value: unknown): unknown }
type McpHttpServerOptions = NonNullable<Parameters<typeof createMcpHttpServer>[0]>
type RetrievalService = NonNullable<McpHttpServerOptions['retrievalService']>
type McpProposalBridge = NonNullable<McpHttpServerOptions['proposalBridge']>
type RuntimeServer = ReturnType<typeof createMcpHttpServer>
type ProposalBridge = McpProposalBridge & { close(): void }
interface ControllerStatus { enabled: boolean; hasToken: boolean; running: boolean; host: string; endpoint: string | null; lastError: string | null; port: number | null }
type CreateServer = (options: { port: number; token: string; retrievalService: RetrievalService; proposalBridge: ProposalBridge }) => RuntimeServer

export function createMcpController({ configStore, retrievalService, proposalBridge, createServer = createMcpHttpServer, onStatusChange = () => {} }: { configStore?: ConfigStore; retrievalService?: RetrievalService; proposalBridge?: ProposalBridge; createServer?: CreateServer; onStatusChange?: (status: ControllerStatus) => void } = {}) {
  if (!configStore || !retrievalService || !proposalBridge) throw new Error('createMcpController requires config, retrieval and proposal dependencies')
  const requiredConfigStore = configStore; const requiredRetrievalService = retrievalService; const requiredProposalBridge = proposalBridge
  let server: RuntimeServer | null = null; let lastError: string | null = null
  const getStatus = (): ControllerStatus => { const config = requiredConfigStore.getPublicConfig(); const runtime = server?.getStatus() || { running: false, host: '127.0.0.1', port: null }; return { ...config, ...runtime, endpoint: runtime.running ? `http://127.0.0.1:${runtime.port}/mcp` : null, lastError } }
  const emitStatus = (): void => onStatusChange(getStatus())
  const stopRuntime = async (): Promise<void> => { if (!server) return; const current = server; server = null; await current.stop() }
  async function startRuntime(): Promise<ControllerStatus> {
    const config = requiredConfigStore.getPublicConfig(); if (!config.enabled) return getStatus(); let nextServer: RuntimeServer | null = null
    try { const token = requiredConfigStore.ensureToken(); await stopRuntime(); nextServer = createServer({ port: config.port, token, retrievalService: requiredRetrievalService, proposalBridge: requiredProposalBridge }); await nextServer.start(); server = nextServer; lastError = null }
    catch (error) { await nextServer?.stop().catch(() => {}); lastError = error instanceof Error ? error.message : String(error); throw error }
    finally { emitStatus() }
    return getStatus()
  }
  return {
    async initialize(): Promise<ControllerStatus> { if (!requiredConfigStore.getPublicConfig().enabled) { emitStatus(); return getStatus() } try { return await startRuntime() } catch { return getStatus() } },
    async enable({ port }: { port?: unknown } = {}): Promise<ControllerStatus> { if (port != null) requiredConfigStore.setPort(port); requiredConfigStore.ensureToken(); requiredConfigStore.setEnabled(true); try { return await startRuntime() } catch (error) { requiredConfigStore.setEnabled(false); emitStatus(); throw error } },
    async disable(): Promise<ControllerStatus> { requiredConfigStore.setEnabled(false); await stopRuntime(); lastError = null; emitStatus(); return getStatus() },
    async rotateToken(): Promise<ControllerStatus> { const wasEnabled = requiredConfigStore.getPublicConfig().enabled; await stopRuntime(); requiredConfigStore.rotateToken(); if (wasEnabled) return startRuntime(); emitStatus(); return getStatus() },
    getStatus,
    getClaudeCodeConfig() { const config = requiredConfigStore.getPublicConfig(); if (!server?.getStatus().running) throw new Error('Start MCP before copying client configuration'); return { mcpServers: { unpressnote: { type: 'http', url: `http://127.0.0.1:${config.port}/mcp`, headers: { Authorization: `Bearer ${requiredConfigStore.getToken()}` } } } } },
    async close(): Promise<void> { requiredProposalBridge.close(); await stopRuntime() },
  }
}
