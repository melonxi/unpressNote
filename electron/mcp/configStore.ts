import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const DEFAULT_MCP_PORT = 19421
type RawConfig = { enabled: boolean; port: number; encryptedToken: string | null }
interface SafeStorage { isEncryptionAvailable?(): boolean; encryptString(value: string): Buffer; decryptString(value: Buffer): string }
interface FileSystem { readFileSync(path: string, encoding: 'utf8'): string; mkdirSync(path: string, options: { recursive: boolean }): unknown; writeFileSync(path: string, contents: string, options: { mode: number }): unknown; renameSync(from: string, to: string): unknown }

export function validatePort(value: unknown): number {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('MCP port must be an integer between 1024 and 65535')
  return port
}

export function createMcpConfigStore({ filePath, safeStorage, fsImpl = fs, randomBytes = crypto.randomBytes }: { filePath?: string; safeStorage?: SafeStorage; fsImpl?: FileSystem; randomBytes?: (size: number) => Buffer } = {}) {
  if (!filePath) throw new Error('createMcpConfigStore requires filePath')
  const readRaw = (): RawConfig => {
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(filePath, 'utf8')) as Record<string, unknown>
      return { enabled: parsed.enabled === true, port: validatePort(parsed.port ?? DEFAULT_MCP_PORT), encryptedToken: typeof parsed.encryptedToken === 'string' ? parsed.encryptedToken : null }
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return { enabled: false, port: DEFAULT_MCP_PORT, encryptedToken: null }
      throw error
    }
  }
  const writeRaw = (config: RawConfig): void => { fsImpl.mkdirSync(path.dirname(filePath), { recursive: true }); const tempPath = `${filePath}.tmp`; fsImpl.writeFileSync(tempPath, JSON.stringify(config, null, 2), { mode: 0o600 }); fsImpl.renameSync(tempPath, filePath) }
  const requireEncryption = (): SafeStorage => { if (!safeStorage || safeStorage.isEncryptionAvailable?.() !== true) throw new Error('OS credential encryption is unavailable; MCP remains disabled'); return safeStorage }
  const encryptToken = (token: string): string => requireEncryption().encryptString(token).toString('base64')
  const decryptToken = (encryptedToken: string | null): string | null => encryptedToken ? requireEncryption().decryptString(Buffer.from(encryptedToken, 'base64')) : null
  const getPublicConfig = () => { const config = readRaw(); return { enabled: config.enabled, port: config.port, hasToken: Boolean(config.encryptedToken) } }
  const getToken = () => decryptToken(readRaw().encryptedToken)
  const rotateToken = () => { const config = readRaw(); const token = randomBytes(32).toString('base64url'); writeRaw({ ...config, encryptedToken: encryptToken(token) }); return token }
  const update = (patch: Partial<RawConfig>) => { const config = readRaw(); const next: RawConfig = { ...config, ...patch, port: validatePort(patch.port ?? config.port) }; writeRaw(next); return { enabled: next.enabled, port: next.port, hasToken: Boolean(next.encryptedToken) } }
  return { ensureToken: () => getToken() || rotateToken(), getPublicConfig, getToken, rotateToken, setEnabled: (enabled: unknown) => update({ enabled: enabled === true }), setPort: (port: unknown) => update({ port: validatePort(port) }) }
}
