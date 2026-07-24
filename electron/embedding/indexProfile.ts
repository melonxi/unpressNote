import fs from 'node:fs'
import path from 'node:path'

export const PROFILE_FILENAME = 'index-profile.json'

const REQUIRED_FIELDS = [
  'schemaVersion',
  'embeddingProvider',
  'embeddingModel',
  'embeddingDim',
  'embeddingDtype',
  'embeddingRevision',
] as const

export interface IndexProfile {
  schemaVersion: number
  embeddingProvider: string
  embeddingModel: string
  embeddingDim: number
  embeddingDtype: string
  embeddingRevision: string
  [field: string]: unknown
}

const REQUIRED_FIELD_TYPES: Record<(typeof REQUIRED_FIELDS)[number], 'number' | 'string'> = {
  schemaVersion: 'number',
  embeddingProvider: 'string',
  embeddingModel: 'string',
  embeddingDim: 'number',
  embeddingDtype: 'string',
  embeddingRevision: 'string',
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function profilePath(dir: string): string {
  return path.join(dir, PROFILE_FILENAME)
}

function validateProfile(profile: unknown): asserts profile is IndexProfile {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error('profile must be an object')
  }

  const record = profile as Record<string, unknown>
  for (const field of REQUIRED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(record, field)) {
      throw new Error(`missing required field '${field}'`)
    }
    if (typeof record[field] !== REQUIRED_FIELD_TYPES[field]) {
      throw new Error(`field '${field}' must be a ${REQUIRED_FIELD_TYPES[field]}`)
    }
  }
}

function readProfile(dir: string): IndexProfile | null {
  const filePath = profilePath(dir)
  if (!fs.existsSync(filePath)) return null

  try {
    const profile: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    validateProfile(profile)
    return profile
  } catch (error) {
    throw new Error(`index profile at ${filePath} is corrupted: ${errorMessage(error)}`)
  }
}

function writeProfile(dir: string, profile: IndexProfile): void {
  const filePath = profilePath(dir)
  const tmpPath = `${filePath}.tmp`
  let primaryError: Error | null = null

  try {
    validateProfile(profile)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(tmpPath, `${JSON.stringify(profile, null, 2)}\n`)
    fs.renameSync(tmpPath, filePath)
  } catch (error) {
    primaryError = new Error(`Failed to write index profile at ${filePath}: ${errorMessage(error)}`)
  }

  let cleanupError: unknown = null
  try {
    fs.rmSync(tmpPath, { force: true })
  } catch (error) {
    cleanupError = error
  }

  if (primaryError) throw primaryError
  if (cleanupError) throw cleanupError
}

function deleteProfile(dir: string): void {
  fs.rmSync(profilePath(dir), { force: true })
}

function formatProfileValue(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value)
}

function compareProfile(stored: IndexProfile, current: IndexProfile): { match: boolean; reasons: string[] } {
  const reasons: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (stored[field] !== current[field]) {
      reasons.push(`${field}: stored ${formatProfileValue(stored[field])}, current ${formatProfileValue(current[field])}`)
    }
  }
  return { match: reasons.length === 0, reasons }
}

export { compareProfile, deleteProfile, readProfile, writeProfile }
