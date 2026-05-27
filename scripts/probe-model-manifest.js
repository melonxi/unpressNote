#!/usr/bin/env node
/**
 * 拉取 Xenova/bge-m3 和 onnx-community/bge-reranker-v2-m3-ONNX 的 q8 ONNX + tokenizer 文件，
 * 流式计算 sha256 + 累计 bytes，输出可粘贴进 modelManifest.js 的 JS 对象字面量。
 *
 * 用法: node scripts/probe-model-manifest.js [--mirror=hf-mirror.com]
 */
const crypto = require('node:crypto')

const args = process.argv.slice(2)
const mirrorArg = args.find((a) => a.startsWith('--mirror='))
const mirror = mirrorArg ? mirrorArg.split('=')[1] : 'hf-mirror.com'

const repoArg = args.find((a) => a.startsWith('--repo='))
const repoFilter = repoArg ? repoArg.split('=')[1] : null

const REPOS = [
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
    repo: 'onnx-community/bge-reranker-v2-m3-ONNX',
    files: [
      'tokenizer.json',
      'tokenizer_config.json',
      'config.json',
      'special_tokens_map.json',
      'onnx/model_quantized.onnx',
    ],
  },
]

async function resolveRevision(repo) {
  const url = `https://${mirror}/api/models/${repo}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`resolveRevision ${repo}: ${res.status}`)
  const json = await res.json()
  return json.sha
}

async function hashFile(repo, revision, name) {
  const url = `https://${mirror}/${repo}/resolve/${revision}/${name}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`hashFile ${name}: ${res.status}`)
  const hash = crypto.createHash('sha256')
  let bytes = 0
  for await (const chunk of res.body) {
    hash.update(chunk)
    bytes += chunk.length
  }
  return { name, sha256: hash.digest('hex'), bytes }
}

async function main() {
  const out = {}
  const repos = repoFilter ? REPOS.filter((r) => r.key === repoFilter) : REPOS
  for (const repoCfg of repos) {
    const revision = await resolveRevision(repoCfg.repo)
    console.error(`\n=== ${repoCfg.repo} @ ${revision.slice(0, 12)} ===`)
    const files = []
    let totalBytes = 0
    for (const name of repoCfg.files) {
      try {
        const meta = await hashFile(repoCfg.repo, revision, name)
        files.push(meta)
        totalBytes += meta.bytes
        console.error(`  ${name}: ${meta.bytes.toString().padStart(12)} bytes  ${meta.sha256.slice(0, 16)}...`)
      } catch (err) {
        console.error(`  ${name}: SKIP (${err.message})`)
        // 文件不存在就跳过；如果是关键 onnx 缺失，整个 task 要回报 BLOCKED
        if (name.endsWith('.onnx')) throw err
      }
    }
    out[repoCfg.key] = { repo: repoCfg.repo, revision, dtype: 'q8', files, totalBytes }
  }
  console.log('module.exports =', JSON.stringify(out, null, 2))
}

main().catch((err) => {
  console.error('FAILED:', err.message)
  process.exit(1)
})
