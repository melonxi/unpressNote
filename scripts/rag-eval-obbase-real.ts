#!/usr/bin/env node

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcess, type SpawnOptionsWithoutStdio } from 'node:child_process'

import { resolveObbaseRealEvalConfig } from '../electron/eval/obbase-real-eval-lib'

const waitOn = require('wait-on') as (options: { resources: string[]; timeout: number }) => Promise<void>

function shouldMirrorLine(line: string): boolean {
  return /\[obbase-real-eval\]|report ready|failed|error|Error|SIGTRAP|exited with signal/i.test(line)
}

function pipeLogged(
  stream: NodeJS.ReadableStream,
  logStream: fs.WriteStream,
  writeConsole: (text: string) => void,
  rawLog = false,
): void {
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

function spawnLogged(
  command: string,
  args: string[],
  opts: SpawnOptionsWithoutStdio & { logStream?: fs.WriteStream } = {},
): ChildProcess {
  const { logStream, ...spawnOpts } = opts
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...spawnOpts })
  if (!child.stdout || !child.stderr) throw new Error('logged child process did not expose stdout/stderr')
  if (logStream) {
    const rawLog = process.env.AIDOC_OBBASE_REAL_RAW_LOG === '1'
    pipeLogged(child.stdout, logStream, (text) => process.stdout.write(text), rawLog)
    pipeLogged(child.stderr, logStream, (text) => process.stderr.write(text), rawLog)
  } else {
    child.stdout.pipe(process.stdout)
    child.stderr.pipe(process.stderr)
  }
  child.on('error', (error) => {
    console.error(`[spawn] ${command} failed:`, error.message)
  })
  return child
}

async function waitForFile(targetPath: string, timeoutMs = 10 * 60 * 1000): Promise<void> {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (fs.existsSync(targetPath)) return
    await new Promise<void>((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`Timed out waiting for report: ${targetPath}`)
}

async function main(): Promise<void> {
  const waitTimeoutMs = Number(process.env.AIDOC_OBBASE_REAL_TIMEOUT_MS || 30 * 60 * 1000)
  const defaultUserDataDir = process.env.AIDOC_EVAL_USER_DATA_DIR
    || path.join(os.tmpdir(), 'unpressnote-obbase-real')
  const baseConfig = resolveObbaseRealEvalConfig({
    ...process.env,
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_EVAL_USER_DATA_DIR: defaultUserDataDir,
  })
  if (!baseConfig.enabled) throw new Error('obbase-real eval configuration is disabled')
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

  let electron: ChildProcess | null = null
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

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
