#!/usr/bin/env node

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const waitOn = require('wait-on')

const { resolveObbaseRealEvalConfig } = require('../electron/eval/obbase-real-eval-lib')

function shouldMirrorLine(line) {
  return /\[obbase-real-eval\]|report ready|failed|error|Error|SIGTRAP|exited with signal/i.test(line)
}

function pipeLogged(stream, logStream, writeConsole, rawLog = false) {
  let buffer = ''
  stream.on('data', (chunk) => {
    const text = chunk.toString()
    if (rawLog) {
      logStream.write(text)
    }
    buffer += text
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (shouldMirrorLine(line)) {
        if (!rawLog) {
          logStream.write(`${line}\n`)
        }
        writeConsole(`${line}\n`)
      }
    }
  })
  stream.on('end', () => {
    if (buffer && shouldMirrorLine(buffer)) {
      if (!rawLog) {
        logStream.write(`${buffer}\n`)
      }
      writeConsole(`${buffer}\n`)
    }
  })
}

function spawnLogged(cmd, args, opts = {}) {
  const { logStream, ...spawnOpts } = opts
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...spawnOpts })
  if (logStream) {
    const rawLog = process.env.AIDOC_OBBASE_REAL_RAW_LOG === '1'
    pipeLogged(child.stdout, logStream, (text) => process.stdout.write(text), rawLog)
    pipeLogged(child.stderr, logStream, (text) => process.stderr.write(text), rawLog)
  } else {
    child.stdout.pipe(process.stdout)
    child.stderr.pipe(process.stderr)
  }
  child.on('error', (err) => {
    console.error(`[spawn] ${cmd} failed:`, err.message)
  })
  return child
}

async function waitForFile(targetPath, timeoutMs = 10 * 60 * 1000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (fs.existsSync(targetPath)) return true
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`Timed out waiting for report: ${targetPath}`)
}

async function main() {
  const waitTimeoutMs = Number(process.env.AIDOC_OBBASE_REAL_TIMEOUT_MS || 30 * 60 * 1000)
  const defaultUserDataDir = process.env.AIDOC_EVAL_USER_DATA_DIR
    || path.join(os.tmpdir(), 'unpressnote-obbase-real')
  const baseConfig = resolveObbaseRealEvalConfig({
    ...process.env,
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_EVAL_USER_DATA_DIR: defaultUserDataDir,
  })
  const reportJsonPath = path.resolve(baseConfig.reportJsonPath)
  const logPath = path.resolve(process.env.AIDOC_OBBASE_REAL_LOG || 'docs/rag/eval/obbase-real-pipeline-run.log')
  fs.mkdirSync(path.dirname(logPath), { recursive: true })
  fs.rmSync(reportJsonPath, { force: true })
  fs.rmSync(logPath, { force: true })
  const logStream = fs.createWriteStream(logPath, { flags: 'a' })
  console.log(`run log: ${logPath}`)

  const userDataDir = baseConfig.userDataDir || defaultUserDataDir
  if (!baseConfig.reuseExistingIndex) {
    fs.rmSync(path.join(userDataDir, 'LanceDB'), { recursive: true, force: true })
  }
  const env = {
    ...process.env,
    NODE_ENV: 'development',
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_EVAL_USER_DATA_DIR: userDataDir,
    AIDOC_RAG_ADD_BATCH_SIZE: process.env.AIDOC_RAG_ADD_BATCH_SIZE || '1',
    ELECTRON_RENDERER_URL: 'http://127.0.0.1:4173',
  }

  const runnerCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const vite = spawnLogged(runnerCmd, ['vite', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
    cwd: process.cwd(),
    env,
    logStream,
  })

  let electron = null
  try {
    await waitOn({ resources: ['http://127.0.0.1:4173'], timeout: 60_000 })
    electron = spawnLogged(runnerCmd, ['electron', '.'], {
      cwd: process.cwd(),
      env,
      logStream,
    })

    await waitForFile(reportJsonPath, waitTimeoutMs)
    console.log(`report ready: ${reportJsonPath}`)
  } finally {
    if (electron && !electron.killed) electron.kill('SIGTERM')
    if (!vite.killed) vite.kill('SIGTERM')
    logStream.end()
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
