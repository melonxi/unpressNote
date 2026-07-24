import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { resolveCompiledElectronDirectory, resolveUserDataDir } from './eval-inference-helper'

test('resolveCompiledElectronDirectory requires the compiled worker entry', () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-eval-runtime-'))
  try {
    assert.throws(
      () => resolveCompiledElectronDirectory(projectRoot),
      /npm run build:electron/,
    )
    const workerDirectory = path.join(projectRoot, 'dist_electron', 'electron', 'inference')
    fs.mkdirSync(workerDirectory, { recursive: true })
    fs.writeFileSync(path.join(workerDirectory, 'inferenceWorker.js'), '')
    assert.equal(
      resolveCompiledElectronDirectory(projectRoot),
      path.join(projectRoot, 'dist_electron', 'electron'),
    )
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('resolveUserDataDir honors the explicit evaluation user-data override', () => {
  const previous = process.env.EVAL_USER_DATA_DIR
  process.env.EVAL_USER_DATA_DIR = '/tmp/aidoc-eval-user-data'
  try {
    assert.equal(resolveUserDataDir(), '/tmp/aidoc-eval-user-data')
  } finally {
    if (previous === undefined) delete process.env.EVAL_USER_DATA_DIR
    else process.env.EVAL_USER_DATA_DIR = previous
  }
})
