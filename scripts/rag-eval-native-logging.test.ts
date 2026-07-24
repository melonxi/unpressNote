import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { configureQuietNativeLogging } from './rag-eval-native-logging'

test('configureQuietNativeLogging defaults LanceDB native logs to warn without colors', () => {
  const env: NodeJS.ProcessEnv = {}

  const result = configureQuietNativeLogging(env)

  assert.equal(env.LANCEDB_LOG, 'warn')
  assert.equal(env.LANCEDB_LOG_STYLE, 'never')
  assert.deepEqual(result.applied, {
    LANCEDB_LOG: 'warn',
    LANCEDB_LOG_STYLE: 'never',
  })
})

test('configureQuietNativeLogging keeps explicit LanceDB log settings', () => {
  const env: NodeJS.ProcessEnv = {
    LANCEDB_LOG: 'trace',
    LANCEDB_LOG_STYLE: 'always',
  }

  const result = configureQuietNativeLogging(env)

  assert.equal(env.LANCEDB_LOG, 'trace')
  assert.equal(env.LANCEDB_LOG_STYLE, 'always')
  assert.deepEqual(result.applied, {})
})

test('configureQuietNativeLogging can be disabled for native log debugging', () => {
  const env: NodeJS.ProcessEnv = {
    AIDOC_RAG_EVAL_VERBOSE_NATIVE_LOGS: '1',
  }

  const result = configureQuietNativeLogging(env)

  assert.equal(env.LANCEDB_LOG, undefined)
  assert.equal(env.LANCEDB_LOG_STYLE, undefined)
  assert.equal(result.verboseNativeLogs, true)
})

test('eval runners configure native logging before loading LanceDB', () => {
  const repoRoot = path.join(__dirname, '..')
  for (const scriptName of ['rag-eval-retrieval.ts', 'rag-eval-agentic.ts']) {
    const source = fs.readFileSync(path.join(repoRoot, 'scripts', scriptName), 'utf8')
    const configureIndex = source.indexOf('configureQuietNativeLogging(process.env)')
    const lancedbRequireIndex = source.indexOf("require('@lancedb/lancedb')")

    assert.notEqual(configureIndex, -1, `${scriptName} should configure native logging`)
    assert.notEqual(lancedbRequireIndex, -1, `${scriptName} should load LanceDB`)
    assert.ok(
      configureIndex < lancedbRequireIndex,
      `${scriptName} should configure native logging before requiring LanceDB`,
    )
  }
})
