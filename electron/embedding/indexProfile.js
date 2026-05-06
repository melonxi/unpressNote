const fs = require('node:fs')
const path = require('node:path')

const PROFILE_FILENAME = 'index-profile.json'
const REQUIRED_FIELDS = [
  'schemaVersion',
  'embeddingProvider',
  'embeddingModel',
  'embeddingDim',
]

function profilePath(dir) {
  return path.join(dir, PROFILE_FILENAME)
}

function validateProfile(profile) {
  for (const field of REQUIRED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(profile, field)) {
      throw new Error(`missing required field '${field}'`)
    }
  }
}

function readProfile(dir) {
  const filePath = profilePath(dir)
  if (!fs.existsSync(filePath)) {
    return null
  }

  try {
    const profile = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    validateProfile(profile)
    return profile
  } catch (error) {
    throw new Error(`index profile at ${filePath} is corrupted: ${error.message}`)
  }
}

function writeProfile(dir, profile) {
  const filePath = profilePath(dir)
  const tmpPath = `${filePath}.tmp`

  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(tmpPath, `${JSON.stringify(profile, null, 2)}\n`)
    fs.renameSync(tmpPath, filePath)
  } catch (error) {
    throw new Error(`Failed to write index profile at ${filePath}: ${error.message}`)
  } finally {
    fs.rmSync(tmpPath, { force: true })
  }
}

function deleteProfile(dir) {
  fs.rmSync(profilePath(dir), { force: true })
}

function formatProfileValue(value) {
  return typeof value === 'string' ? JSON.stringify(value) : String(value)
}

function compareProfile(stored, current) {
  const reasons = []

  for (const field of REQUIRED_FIELDS) {
    if (stored[field] !== current[field]) {
      reasons.push(`${field}: stored ${formatProfileValue(stored[field])}, current ${formatProfileValue(current[field])}`)
    }
  }

  return {
    match: reasons.length === 0,
    reasons,
  }
}

module.exports = {
  PROFILE_FILENAME,
  compareProfile,
  deleteProfile,
  readProfile,
  writeProfile,
}
