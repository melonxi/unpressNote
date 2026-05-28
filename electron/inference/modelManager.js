const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const EventEmitter = require('node:events')

class MirrorUnreachableError extends Error {
  constructor(message) {
    super(message)
    this.name = 'MirrorUnreachableError'
  }
}

function modelDirFor(userDataDir, repo, revision) {
  // revision 仅参与 SHA256 验证，不进文件系统路径；transformers v4 local_files_only 在 <root>/<repo>/ 下查找
  return path.join(userDataDir, 'models', 'transformers', ...repo.split('/'))
}

async function fileSha256(filePath) {
  const buf = await fs.readFile(filePath)
  return crypto.createHash('sha256').update(buf).digest('hex')
}

async function classifyFile(filePath, expectedSha) {
  try {
    const sha = await fileSha256(filePath)
    return sha === expectedSha ? 'ready' : 'partial'
  } catch (err) {
    if (err.code === 'ENOENT') return 'missing'
    throw err
  }
}

async function classifyManifestEntry(userDataDir, entry) {
  if (!entry.files || entry.files.length === 0) return 'ready'
  const baseDir = modelDirFor(userDataDir, entry.repo, entry.revision)
  let saw = { ready: 0, missing: 0, partial: 0 }
  for (const file of entry.files) {
    const state = await classifyFile(path.join(baseDir, file.name), file.sha256)
    saw[state] += 1
  }
  if (saw.ready === entry.files.length) return 'ready'
  if (saw.missing === entry.files.length) return 'missing'
  return 'partial'
}

async function downloadFile(fetchFn, mirror, entry, file, baseDir, emitter, baseProgress) {
  const url = `https://${mirror}/${entry.repo}/resolve/${entry.revision}/${file.name}`
  const finalPath = path.join(baseDir, file.name)
  const partialPath = `${finalPath}.partial`
  await fs.mkdir(path.dirname(finalPath), { recursive: true })

  let existingBytes = 0
  try {
    const stat = await fs.stat(partialPath)
    existingBytes = stat.size
  } catch (_) {}

  const headers = {}
  if (existingBytes > 0) {
    headers.Range = `bytes=${existingBytes}-`
  }
  const res = await fetchFn(url, { headers })
  if (!res.ok && res.status !== 206) {
    throw new MirrorUnreachableError(`download ${file.name} HTTP ${res.status}`)
  }
  const chunk = Buffer.from(await res.arrayBuffer())
  await fs.appendFile(partialPath, chunk)

  const sha = await fileSha256(partialPath)
  if (sha !== file.sha256) {
    await fs.rm(partialPath, { force: true })
    throw new Error(`sha256 mismatch for ${file.name}`)
  }
  await fs.rename(partialPath, finalPath)

  emitter.emit('progress', {
    stage: 'download',
    model: entry.repo,
    file: file.name,
    downloadedBytes: baseProgress + file.bytes,
    totalBytes: entry.totalBytes,
  })
}

async function downloadEntry(fetchFn, mirror, entry, userDataDir, emitter) {
  const baseDir = modelDirFor(userDataDir, entry.repo, entry.revision)
  await fs.mkdir(baseDir, { recursive: true })
  let progressBase = 0
  for (const file of entry.files) {
    const filePath = path.join(baseDir, file.name)
    const fileState = await classifyFile(filePath, file.sha256)
    if (fileState === 'ready') {
      progressBase += file.bytes
      emitter.emit('progress', {
        stage: 'skip',
        model: entry.repo,
        file: file.name,
        downloadedBytes: progressBase,
        totalBytes: entry.totalBytes,
      })
      continue
    }
    let attempt = 0
    let lastErr
    while (attempt < 3) {
      try {
        await downloadFile(fetchFn, mirror, entry, file, baseDir, emitter, progressBase)
        progressBase += file.bytes
        lastErr = null
        break
      } catch (err) {
        lastErr = err
        attempt += 1
      }
    }
    if (lastErr) {
      throw new MirrorUnreachableError(`failed ${file.name} after 3 attempts: ${lastErr.message}`)
    }
  }
}

function createModelManager({ userDataDir, manifest, mirror, fetch: fetchImpl }) {
  const emitter = new EventEmitter()
  const fetchFn = fetchImpl || globalThis.fetch

  async function status() {
    return {
      embed: await classifyManifestEntry(userDataDir, manifest.embed),
      rerank: await classifyManifestEntry(userDataDir, manifest.rerank),
    }
  }

  async function ensureReady() {
    for (const kind of ['embed', 'rerank']) {
      const entry = manifest[kind]
      if (!entry || !entry.files || entry.files.length === 0) continue
      const state = await classifyManifestEntry(userDataDir, entry)
      if (state === 'ready') continue
      await downloadEntry(fetchFn, mirror, entry, userDataDir, emitter)
    }
  }

  // modelDirFor 不再包含 revision 段后，删的是整个 <repo>/ 树（含历史 revision 残留文件）。
  // 生产中只用于手工排障 IPC；revision 切换走 purgeStaleRepos。
  async function purge(kind) {
    const entry = manifest[kind]
    if (!entry) throw new Error(`unknown kind: ${kind}`)
    const dir = modelDirFor(userDataDir, entry.repo, entry.revision)
    await fs.rm(dir, { recursive: true, force: true })
  }

  async function purgeStaleRepos(knownRepos) {
    const known = new Set(knownRepos)
    const root = path.join(userDataDir, 'models', 'transformers')
    const purged = []
    let orgs = []
    try {
      orgs = await fs.readdir(root, { withFileTypes: true })
    } catch (err) {
      if (err.code === 'ENOENT') return { purged: [] }
      return { purged: [], error: err.message }
    }
    for (const orgEntry of orgs) {
      if (!orgEntry.isDirectory()) continue
      const orgDir = path.join(root, orgEntry.name)
      let names = []
      try {
        names = await fs.readdir(orgDir, { withFileTypes: true })
      } catch (_) { continue }
      for (const nameEntry of names) {
        if (!nameEntry.isDirectory()) continue
        const fullRepo = `${orgEntry.name}/${nameEntry.name}`
        if (known.has(fullRepo)) continue
        try {
          await fs.rm(path.join(orgDir, nameEntry.name), { recursive: true, force: true })
          purged.push(fullRepo)
        } catch (err) {
          emitter.emit('progress', { stage: 'purge-failed', repo: fullRepo, error: err.message })
        }
      }
    }
    return { purged }
  }

  function modelDir(kind) {
    const entry = manifest[kind]
    return entry ? modelDirFor(userDataDir, entry.repo, entry.revision) : null
  }

  function rootDir() {
    return path.join(userDataDir, 'models', 'transformers')
  }

  function on(...args) { emitter.on(...args) }
  function off(...args) { emitter.off(...args) }

  return { status, ensureReady, purge, purgeStaleRepos, modelDir, rootDir, on, off, _emitter: emitter }
}

module.exports = { createModelManager, MirrorUnreachableError, modelDirFor }
