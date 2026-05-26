const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  compareProfile,
  deleteProfile,
  readProfile,
  writeProfile,
} = require('./indexProfile')

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-index-profile-'))
  try {
    return fn(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function profile(overrides = {}) {
  return {
    schemaVersion: 3,
    embeddingProvider: 'transformers.js',
    embeddingModel: 'bge-m3',
    embeddingDim: 1024,
    embeddingDtype: 'q8',
    embeddingRevision: '4de13258303883538bd53b696b452bf8099f0858',
    createdAt: '2026-05-06T00:00:00.000Z',
    ...overrides,
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

test('indexProfile readProfile returns null when file is absent', () => {
  withTempDir((dir) => {
    assert.equal(readProfile(dir), null)
  })
})

test('indexProfile readProfile throws on unparseable JSON and names the file', () => {
  withTempDir((dir) => {
    const filePath = path.join(dir, 'index-profile.json')
    fs.writeFileSync(filePath, '{bad json\n')

    assert.throws(
      () => readProfile(dir),
      new RegExp(`index profile at ${escapeRegExp(filePath)} is corrupted: .*`),
    )
  })
})

test('indexProfile readProfile throws when required field embeddingModel is missing', () => {
  withTempDir((dir) => {
    const filePath = path.join(dir, 'index-profile.json')
    const value = profile()
    delete value.embeddingModel
    fs.writeFileSync(filePath, `${JSON.stringify(value)}\n`)

    assert.throws(
      () => readProfile(dir),
      new RegExp(`index profile at ${escapeRegExp(filePath)} is corrupted: missing required field 'embeddingModel'`),
    )
  })
})

test('indexProfile writeProfile round-trips through readProfile', () => {
  withTempDir((dir) => {
    const value = profile({ updatedAt: '2026-05-07T00:00:00.000Z' })

    writeProfile(dir, value)

    assert.deepEqual(readProfile(dir), value)
  })
})

test('indexProfile writeProfile rejects missing embeddingModel and does not leave profile file', () => {
  withTempDir((dir) => {
    const filePath = path.join(dir, 'index-profile.json')
    const value = profile()
    delete value.embeddingModel

    assert.throws(
      () => writeProfile(dir, value),
      new RegExp(`Failed to write index profile at ${escapeRegExp(filePath)}: missing required field 'embeddingModel'`),
    )
    assert.equal(fs.existsSync(filePath), false)
  })
})

test('indexProfile writeProfile removes temp file when fs.renameSync is mocked to throw', () => {
  withTempDir((dir) => {
    const originalRenameSync = fs.renameSync
    fs.renameSync = () => {
      throw new Error('rename failed')
    }

    try {
      assert.throws(
        () => writeProfile(dir, profile()),
        new RegExp(`Failed to write index profile at ${escapeRegExp(path.join(dir, 'index-profile.json'))}: rename failed`),
      )
      assert.equal(fs.existsSync(path.join(dir, 'index-profile.json.tmp')), false)
    } finally {
      fs.renameSync = originalRenameSync
    }
  })
})

test('indexProfile writeProfile reports rename failure when temp cleanup also fails', () => {
  withTempDir((dir) => {
    const originalRenameSync = fs.renameSync
    const originalRmSync = fs.rmSync
    fs.renameSync = () => {
      throw new Error('rename failed')
    }
    fs.rmSync = (target, options) => {
      if (target === path.join(dir, 'index-profile.json.tmp')) {
        throw new Error('cleanup failed')
      }
      return originalRmSync(target, options)
    }

    try {
      assert.throws(
        () => writeProfile(dir, profile()),
        new RegExp(`Failed to write index profile at ${escapeRegExp(path.join(dir, 'index-profile.json'))}: rename failed`),
      )
    } finally {
      fs.renameSync = originalRenameSync
      fs.rmSync = originalRmSync
    }
  })
})

test('indexProfile deleteProfile removes the profile file and ignores missing files', () => {
  withTempDir((dir) => {
    writeProfile(dir, profile())

    deleteProfile(dir)
    deleteProfile(dir)

    assert.equal(fs.existsSync(path.join(dir, 'index-profile.json')), false)
  })
})

test('indexProfile compareProfile returns match when identity fields agree and ignores timestamp differences', () => {
  const stored = profile({ createdAt: '2026-05-06T00:00:00.000Z' })
  const current = profile({ createdAt: '2026-05-07T00:00:00.000Z' })

  assert.deepEqual(compareProfile(stored, current), { match: true, reasons: [] })
})

test('indexProfile compareProfile reports every identity mismatch', () => {
  assert.deepEqual(
    compareProfile(profile(), {
      schemaVersion: 4,
      embeddingProvider: 'openai',
      embeddingModel: 'nomic-embed-text',
      embeddingDim: 768,
      embeddingDtype: 'fp16',
      embeddingRevision: 'ffffffffffffffffffffffffffffffffffffffff',
    }),
    {
      match: false,
      reasons: [
        'schemaVersion: stored 3, current 4',
        'embeddingProvider: stored "transformers.js", current "openai"',
        'embeddingModel: stored "bge-m3", current "nomic-embed-text"',
        'embeddingDim: stored 1024, current 768',
        'embeddingDtype: stored "q8", current "fp16"',
        'embeddingRevision: stored "4de13258303883538bd53b696b452bf8099f0858", current "ffffffffffffffffffffffffffffffffffffffff"',
      ],
    },
  )
})
