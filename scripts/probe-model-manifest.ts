#!/usr/bin/env node
/**
 * 拉取 Xenova/bge-m3 和 onnx-community/bge-reranker-base-ONNX 的 q8 ONNX + tokenizer 文件，
 * 流式计算 sha256 + 累计 bytes，输出可粘贴进 modelManifest.ts 的对象字面量。
 *
 * 用法: npx tsx scripts/probe-model-manifest.ts [--mirror=hf-mirror.com]
 */
import crypto from 'node:crypto'

interface ProbeFile {
  name: string
  sha256: string
  bytes: number
}

interface ProbeRepository {
  key: string
  repo: string
  files: string[]
}

interface ProbedRepository {
  repo: string
  revision: string
  dtype: 'q8'
  files: ProbeFile[]
  totalBytes: number
}

const args = process.argv.slice(2)
const mirrorArg = args.find((a) => a.startsWith('--mirror='))
const mirror = mirrorArg ? mirrorArg.split('=')[1] : 'hf-mirror.com'

const repoArg = args.find((a) => a.startsWith('--repo='))
const repoFilter = repoArg ? repoArg.split('=')[1] : null

const REPOS: ProbeRepository[] = [
  {
    key: 'embed',
    repo: 'Xenova/bge-m3',
    files: [
      'tokenizer.json',
      'tokenizer_config.json',
      'config.json',
      'special_tokens_map.json',
      'onnx/model_quantized.onnx',
    ],
  },
  {
    key: 'rerank',
    repo: 'onnx-community/bge-reranker-base-ONNX',
    files: [
      'tokenizer.json',
      'tokenizer_config.json',
      'config.json',
      'special_tokens_map.json',
      'onnx/model_quantized.onnx',
    ],
  },
]

async function resolveRevision(repo: string): Promise<string> {
  const url = `https://${mirror}/api/models/${repo}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`resolveRevision ${repo}: ${res.status}`)
  const payload: unknown = await res.json()
  if (!payload || typeof payload !== 'object' || typeof (payload as { sha?: unknown }).sha !== 'string') {
    throw new Error(`resolveRevision ${repo}: response is missing sha`)
  }
  return (payload as { sha: string }).sha
}

async function hashFile(repo: string, revision: string, name: string): Promise<ProbeFile> {
  const url = `https://${mirror}/${repo}/resolve/${revision}/${name}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`hashFile ${name}: ${res.status}`)
  const hash = crypto.createHash('sha256')
  let bytes = 0
  if (!res.body) throw new Error(`hashFile ${name}: response body is empty`)
  for await (const chunk of res.body) {
    hash.update(chunk)
    bytes += chunk.length
  }
  return { name, sha256: hash.digest('hex'), bytes }
}

async function main() {
  const out: Record<string, ProbedRepository> = {}
  const repos = repoFilter ? REPOS.filter((r) => r.key === repoFilter) : REPOS
  for (const repoCfg of repos) {
    const revision = await resolveRevision(repoCfg.repo)
    console.error(`\n=== ${repoCfg.repo} @ ${revision.slice(0, 12)} ===`)
    const files: ProbeFile[] = []
    let totalBytes = 0
    for (const name of repoCfg.files) {
      try {
        const meta = await hashFile(repoCfg.repo, revision, name)
        files.push(meta)
        totalBytes += meta.bytes
        console.error(`  ${name}: ${meta.bytes.toString().padStart(12)} bytes  ${meta.sha256.slice(0, 16)}...`)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`  ${name}: SKIP (${message})`)
        // 文件不存在就跳过；如果是关键 onnx 缺失，整个 task 要回报 BLOCKED
        if (name.endsWith('.onnx')) throw error
      }
    }
    out[repoCfg.key] = { repo: repoCfg.repo, revision, dtype: 'q8', files, totalBytes }
  }
  console.log('module.exports =', JSON.stringify(out, null, 2))
}

main().catch((error: unknown) => {
  console.error('FAILED:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
