const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

type RecordValue = Record<string, unknown>

export interface EvalRunManifest extends RecordValue {
  schemaVersion: number
  fingerprint: string
  questionIds: string[]
  createdAt: string
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as RecordValue)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, stableValue(item)]),
  )
}

export function stableJson(value: unknown): string {
  return JSON.stringify(stableValue(value))
}

export function createRunFingerprint(value: unknown): string {
  return crypto.createHash('sha256').update(stableJson(value)).digest('hex')
}

function ensureDirectory(directory: string): void {
  fs.mkdirSync(directory, { recursive: true })
}

function writeJsonAtomic(filePath: string, value: unknown): void {
  ensureDirectory(path.dirname(filePath))
  const temporary = `${filePath}.tmp-${process.pid}`
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(temporary, filePath)
}

export function readJsonl(filePath: string): RecordValue[] {
  if (!fs.existsSync(filePath)) return []
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  const records: RecordValue[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (!line) continue
    try {
      const parsed = JSON.parse(line)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        records.push(parsed as RecordValue)
      }
    } catch (error) {
      // A process can be terminated between writing bytes and the trailing
      // newline. Only tolerate a malformed final line; earlier corruption
      // would make resume unsafe.
      const hasNonEmptyLaterLine = lines.slice(index + 1).some((item: string) => item.trim())
      if (hasNonEmptyLaterLine) throw error
    }
  }
  return records
}

export function initializeRunState({
  runDirectory,
  identity,
  questionIds,
  resume,
}: {
  runDirectory: string
  identity: unknown
  questionIds: string[]
  resume: boolean
}): {
  manifest: EvalRunManifest
  entriesPath: string
  progressPath: string
  completedById: Map<string, RecordValue>
} {
  ensureDirectory(runDirectory)
  const manifestPath = path.join(runDirectory, 'manifest.json')
  const entriesPath = path.join(runDirectory, 'per-question.jsonl')
  const progressPath = path.join(runDirectory, 'progress.json')
  const fingerprint = createRunFingerprint({ identity, questionIds })
  const existingManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as EvalRunManifest
    : null

  if (existingManifest && existingManifest.fingerprint !== fingerprint) {
    throw new Error(
      `Eval run directory belongs to a different fixture/config fingerprint: ${runDirectory}`,
    )
  }
  if (existingManifest && !resume && fs.existsSync(entriesPath)) {
    throw new Error(
      `Eval run directory already contains checkpoints and resume is disabled: ${runDirectory}`,
    )
  }

  const manifest = existingManifest || {
    schemaVersion: 1,
    fingerprint,
    questionIds: [...questionIds],
    createdAt: new Date().toISOString(),
  }
  if (!existingManifest) writeJsonAtomic(manifestPath, manifest)

  const completedById = new Map<string, RecordValue>()
  if (resume) {
    for (const record of readJsonl(entriesPath)) {
      if (typeof record.id === 'string') completedById.set(record.id, record)
    }
  }
  return { manifest, entriesPath, progressPath, completedById }
}

export function appendCheckpoint(filePath: string, entry: unknown): void {
  ensureDirectory(path.dirname(filePath))
  fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`)
}

export function writeRunProgress(filePath: string, progress: RecordValue): void {
  writeJsonAtomic(filePath, {
    schemaVersion: 1,
    ...progress,
    updatedAt: new Date().toISOString(),
  })
}
