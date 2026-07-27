const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { createAiSecretStore } = require('./aiSecretStore')

function makeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (value) => Buffer.from(`sealed:${value}`),
    decryptString: (value) => value.toString('utf8').replace(/^sealed:/, ''),
  }
}

test('AI secrets are encrypted at rest and never exposed in the stored JSON', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-secret-store-'))
  const filePath = path.join(directory, 'ai-secrets.json')
  const store = createAiSecretStore({ filePath, safeStorage: makeSafeStorage() })

  store.set('profile-1', 'super-secret')

  assert.equal(store.has('profile-1'), true)
  assert.equal(store.get('profile-1'), 'super-secret')
  assert.doesNotMatch(fs.readFileSync(filePath, 'utf8'), /super-secret/)
  store.delete('profile-1')
  assert.equal(store.has('profile-1'), false)
  fs.rmSync(directory, { recursive: true, force: true })
})

test('AI secret store refuses writes when OS encryption is unavailable', () => {
  const store = createAiSecretStore({ filePath: path.join(os.tmpdir(), 'aidoc-no-secret-store.json'), safeStorage: makeSafeStorage(false) })
  assert.throws(() => store.set('profile-1', 'super-secret'), /secure storage is unavailable/)
  assert.equal(store.has('profile-1'), false)
})
