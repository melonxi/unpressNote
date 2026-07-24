import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'

type FileState = 'ready' | 'missing' | 'partial'
type ModelKind = 'embed' | 'rerank'

export interface ModelFile {
  name: string
  sha256: string
  bytes: number
}

export interface ModelEntry {
  repo: string
  revision: string
  files: ModelFile[]
  totalBytes: number
}

export interface ModelManifest {
  embed: ModelEntry
  rerank: ModelEntry
  [kind: string]: ModelEntry
}

interface FetchResponse {
  ok: boolean
  status: number
  arrayBuffer(): Promise<ArrayBuffer>
}

type FetchImplementation = (url: string, options: { headers: Record<string, string> }) => Promise<FetchResponse>

interface NodeError {
  code?: string
  message?: string
}

export class MirrorUnreachableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MirrorUnreachableError'
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null ? (error as NodeError).code : undefined
}

function modelDirFor(userDataDir: string, repo: string, revision: string): string {
  void revision
  return path.join(userDataDir, 'models', 'transformers', ...repo.split('/'))
}

async function fileSha256(filePath: string): Promise<string> {
  return crypto.createHash('sha256').update(await fs.readFile(filePath)).digest('hex')
}

async function classifyFile(filePath: string, expectedSha: string): Promise<FileState> {
  try {
    return (await fileSha256(filePath)) === expectedSha ? 'ready' : 'partial'
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return 'missing'
    throw error
  }
}

async function classifyManifestEntry(userDataDir: string, entry: ModelEntry): Promise<FileState> {
  if (!entry.files || entry.files.length === 0) return 'ready'
  const baseDir = modelDirFor(userDataDir, entry.repo, entry.revision)
  const saw: Record<FileState, number> = { ready: 0, missing: 0, partial: 0 }
  for (const file of entry.files) saw[await classifyFile(path.join(baseDir, file.name), file.sha256)] += 1
  if (saw.ready === entry.files.length) return 'ready'
  if (saw.missing === entry.files.length) return 'missing'
  return 'partial'
}

function emitProgress(emitter: EventEmitter, payload: Record<string, unknown>): void {
  emitter.emit('progress', payload)
}

async function downloadFile(
  fetchFn: FetchImplementation,
  mirror: string,
  entry: ModelEntry,
  file: ModelFile,
  baseDir: string,
  emitter: EventEmitter,
  baseProgress: number,
): Promise<void> {
  const url = `https://${mirror}/${entry.repo}/resolve/${entry.revision}/${file.name}`
  const finalPath = path.join(baseDir, file.name)
  const partialPath = `${finalPath}.partial`
  await fs.mkdir(path.dirname(finalPath), { recursive: true })

  let existingBytes = 0
  try {
    existingBytes = (await fs.stat(partialPath)).size
  } catch {
    // No partial download is normal.
  }
  const headers: Record<string, string> = {}
  if (existingBytes > 0) headers.Range = `bytes=${existingBytes}-`
  const response = await fetchFn(url, { headers })
  if (!response.ok && response.status !== 206) throw new MirrorUnreachableError(`download ${file.name} HTTP ${response.status}`)

  await fs.appendFile(partialPath, Buffer.from(await response.arrayBuffer()))
  if (await fileSha256(partialPath) !== file.sha256) {
    await fs.rm(partialPath, { force: true })
    throw new Error(`sha256 mismatch for ${file.name}`)
  }
  await fs.rename(partialPath, finalPath)
  emitProgress(emitter, {
    stage: 'download',
    model: entry.repo,
    file: file.name,
    downloadedBytes: baseProgress + file.bytes,
    totalBytes: entry.totalBytes,
  })
}

async function downloadEntry(
  fetchFn: FetchImplementation,
  mirror: string,
  entry: ModelEntry,
  userDataDir: string,
  emitter: EventEmitter,
): Promise<void> {
  const baseDir = modelDirFor(userDataDir, entry.repo, entry.revision)
  await fs.mkdir(baseDir, { recursive: true })
  let progressBase = 0
  for (const file of entry.files) {
    const fileState = await classifyFile(path.join(baseDir, file.name), file.sha256)
    if (fileState === 'ready') {
      progressBase += file.bytes
      emitProgress(emitter, { stage: 'skip', model: entry.repo, file: file.name, downloadedBytes: progressBase, totalBytes: entry.totalBytes })
      continue
    }
    let attempt = 0
    let lastError: unknown = null
    while (attempt < 3) {
      try {
        await downloadFile(fetchFn, mirror, entry, file, baseDir, emitter, progressBase)
        progressBase += file.bytes
        lastError = null
        break
      } catch (error) {
        lastError = error
        attempt += 1
      }
    }
    if (lastError) throw new MirrorUnreachableError(`failed ${file.name} after 3 attempts: ${errorMessage(lastError)}`)
  }
}

export interface ModelManager {
  status(): Promise<Record<ModelKind, FileState>>
  ensureReady(): Promise<void>
  purge(kind: string): Promise<void>
  purgeStaleRepos(knownRepos: string[]): Promise<{ purged: string[]; error?: string }>
  modelDir(kind: string): string | null
  rootDir(): string
  on(event: string | symbol, listener: (...args: unknown[]) => void): EventEmitter
  off(event: string | symbol, listener: (...args: unknown[]) => void): EventEmitter
  _emitter: EventEmitter
}

function createModelManager({
  userDataDir,
  manifest,
  mirror,
  fetch: fetchImpl,
}: {
  userDataDir: string
  manifest: ModelManifest
  mirror: string
  fetch?: FetchImplementation
}): ModelManager {
  const emitter = new EventEmitter()
  const fetchFn = fetchImpl ?? (globalThis.fetch.bind(globalThis) as FetchImplementation)

  async function status(): Promise<Record<ModelKind, FileState>> {
    return {
      embed: await classifyManifestEntry(userDataDir, manifest.embed),
      rerank: await classifyManifestEntry(userDataDir, manifest.rerank),
    }
  }

  async function ensureReady(): Promise<void> {
    for (const kind of ['embed', 'rerank'] as const) {
      const entry = manifest[kind]
      if (!entry || !entry.files || entry.files.length === 0) continue
      if (await classifyManifestEntry(userDataDir, entry) !== 'ready') {
        await downloadEntry(fetchFn, mirror, entry, userDataDir, emitter)
      }
    }
  }

  async function purge(kind: string): Promise<void> {
    const entry = manifest[kind]
    if (!entry) throw new Error(`unknown kind: ${kind}`)
    await fs.rm(modelDirFor(userDataDir, entry.repo, entry.revision), { recursive: true, force: true })
  }

  async function purgeStaleRepos(knownRepos: string[]): Promise<{ purged: string[]; error?: string }> {
    const known = new Set(knownRepos)
    const root = path.join(userDataDir, 'models', 'transformers')
    const purged: string[] = []
    let orgs: Awaited<ReturnType<typeof fs.readdir>>
    try {
      orgs = await fs.readdir(root, { withFileTypes: true })
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return { purged }
      return { purged, error: errorMessage(error) }
    }
    for (const orgEntry of orgs) {
      if (!orgEntry.isDirectory()) continue
      const orgDir = path.join(root, orgEntry.name)
      let names: Awaited<ReturnType<typeof fs.readdir>>
      try {
        names = await fs.readdir(orgDir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const nameEntry of names) {
        if (!nameEntry.isDirectory()) continue
        const fullRepo = `${orgEntry.name}/${nameEntry.name}`
        if (known.has(fullRepo)) continue
        try {
          await fs.rm(path.join(orgDir, nameEntry.name), { recursive: true, force: true })
          purged.push(fullRepo)
        } catch (error) {
          emitProgress(emitter, { stage: 'purge-failed', repo: fullRepo, error: errorMessage(error) })
        }
      }
    }
    return { purged }
  }

  return {
    status,
    ensureReady,
    purge,
    purgeStaleRepos,
    modelDir(kind) {
      const entry = manifest[kind]
      return entry ? modelDirFor(userDataDir, entry.repo, entry.revision) : null
    },
    rootDir: () => path.join(userDataDir, 'models', 'transformers'),
    on: (event, listener) => emitter.on(event, listener),
    off: (event, listener) => emitter.off(event, listener),
    _emitter: emitter,
  }
}

export { createModelManager, modelDirFor }
