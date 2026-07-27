import fs from 'node:fs'
import path from 'node:path'

interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
}

interface StoredSecretRecord {
  encrypted: string
  updatedAt: string
}

type StoredSecrets = Record<string, StoredSecretRecord>

export interface AiSecretStore {
  get(profileId: string): string | null
  has(profileId: string): boolean
  set(profileId: string, apiKey: string): void
  delete(profileId: string): void
}

function assertProfileId(profileId: unknown): asserts profileId is string {
  if (typeof profileId !== 'string' || !profileId.trim()) throw new Error('A profile id is required')
}

function readStore(filePath: string): StoredSecrets {
  if (!fs.existsSync(filePath)) return {}
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI secret store is corrupted')
  }
  return parsed as StoredSecrets
}

function writeStore(filePath: string, data: StoredSecrets): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const temporaryPath = `${filePath}.tmp`
  fs.writeFileSync(temporaryPath, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporaryPath, filePath)
}

export function createAiSecretStore({ filePath, safeStorage }: { filePath: string; safeStorage: SafeStorageLike }): AiSecretStore {
  return {
    get(profileId) {
      assertProfileId(profileId)
      if (!safeStorage.isEncryptionAvailable()) return null
      const record = readStore(filePath)[profileId]
      if (!record?.encrypted) return null
      return safeStorage.decryptString(Buffer.from(record.encrypted, 'base64'))
    },
    has(profileId) {
      assertProfileId(profileId)
      if (!safeStorage.isEncryptionAvailable()) return false
      return Boolean(readStore(filePath)[profileId]?.encrypted)
    },
    set(profileId, apiKey) {
      assertProfileId(profileId)
      if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('An API key is required')
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('The operating system secure storage is unavailable; API keys cannot be saved safely')
      }
      const data = readStore(filePath)
      data[profileId] = {
        encrypted: safeStorage.encryptString(apiKey.trim()).toString('base64'),
        updatedAt: new Date().toISOString(),
      }
      writeStore(filePath, data)
    },
    delete(profileId) {
      assertProfileId(profileId)
      const data = readStore(filePath)
      if (!(profileId in data)) return
      delete data[profileId]
      writeStore(filePath, data)
    },
  }
}
