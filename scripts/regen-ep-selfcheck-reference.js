#!/usr/bin/env node
/**
 * 用 CPU EP 跑一次 epSelfCheck fixture，输出可粘回 epSelfCheck.js 的常量。
 *
 * 用法:
 *   node scripts/regen-ep-selfcheck-reference.js
 *   EVAL_USER_DATA_DIR=/path/to/userdata node scripts/regen-ep-selfcheck-reference.js
 *
 * 前置：需要 ensureReady 已下载好当前 manifest 的模型权重（用 scripts/eval-inference-helper.js 同款流程）。
 *
 * Note: 当前 setupEvalInferenceClient() 不接受 devicePreference 参数，默认走 CPU EP。
 * Task 10 引入 device 选择后再视情况调整。
 *
 * Workaround：modelManager 把权重下到 <root>/<repo>/<revision>/<file>，
 * 而 @huggingface/transformers 4.x 解析 local_files_only 时只看 <root>/<repo>/<file>
 * （revision 仅参与 cacheDir，不参与 localPath）。本脚本在 ensureReady 之后
 * 把 revision 子目录里的文件软链接到 <root>/<repo>/<file>，让 transformers 找得到。
 * 这一兜底等到主代码统一加载路径后可删。
 */
const fs = require('node:fs')
const path = require('node:path')
const modelManifest = require('../electron/inference/modelManifest')
const { modelDirFor } = require('../electron/inference/modelManager')
const { setupEvalInferenceClient, resolveUserDataDir } = require('./eval-inference-helper')
const {
  EMBED_SELFCHECK_TEXT,
  RERANK_SELFCHECK_QUERY,
  RERANK_SELFCHECK_PASSAGES,
} = require('../electron/inference/epSelfCheck')

function flattenRevisionFiles(userDataDir, entry) {
  const revisionDir = modelDirFor(userDataDir, entry.repo, entry.revision)
  const repoDir = path.dirname(revisionDir)
  const created = []
  function walk(srcDir, dstDir) {
    for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const src = path.join(srcDir, ent.name)
      const dst = path.join(dstDir, ent.name)
      if (ent.isDirectory()) {
        fs.mkdirSync(dst, { recursive: true })
        walk(src, dst)
        continue
      }
      // skip if already present (real file or matching link)
      if (fs.existsSync(dst)) continue
      try {
        fs.symlinkSync(src, dst)
        created.push(dst)
      } catch (e) {
        // fall back to copy if symlink not permitted
        fs.copyFileSync(src, dst)
        created.push(dst)
      }
    }
  }
  walk(revisionDir, repoDir)
  return created
}

async function rerankFallback(modelDir, entry, query, passages) {
  // worker 当前用 tokenizer(string, { text_pair: array })，新版 transformers 不接受。
  // 这里在脚本内直接调 transformers，按 API 把 query/passages 都展开成等长 array，
  // 再跑一次 rerank 拿 logits。等 worker 修了批量 rerank（task 9 之后）可删掉本兜底。
  const transformers = await import('@huggingface/transformers')
  transformers.env.localModelPath = modelDir
  transformers.env.allowRemoteModels = false
  transformers.env.allowLocalModels = true
  const tokenizer = await transformers.AutoTokenizer.from_pretrained(entry.repo, {
    local_files_only: true,
    revision: entry.revision,
  })
  const model = await transformers.AutoModelForSequenceClassification.from_pretrained(entry.repo, {
    local_files_only: true,
    revision: entry.revision,
    dtype: entry.dtype || 'q8',
  })
  const queries = passages.map(() => query)
  const inputs = tokenizer(queries, {
    text_pair: passages,
    padding: true,
    truncation: true,
  })
  const output = await model(inputs)
  const raw = output?.logits?.data
  return raw ? Array.from(raw).slice(0, passages.length) : []
}

async function main() {
  const userDataDir = resolveUserDataDir()
  const { client, shutdown } = await setupEvalInferenceClient()
  // ensureReady 已被 helper 调用过，权重在 <root>/<repo>/<revision>/ 下。
  // 但 client.embed/rerank 第一次执行会触发 transformers loader 去找扁平路径，
  // 所以先把链接铺好再发请求。
  flattenRevisionFiles(userDataDir, modelManifest.embed)
  flattenRevisionFiles(userDataDir, modelManifest.rerank)

  const embedRes = await client.embed([EMBED_SELFCHECK_TEXT])

  // 优先走 worker 的 rerank；失败则脚本内自己加载 reranker 跑（兼容当前 worker bug）。
  let rerankScores
  try {
    const rerankRes = await client.rerank({
      query: RERANK_SELFCHECK_QUERY,
      passages: RERANK_SELFCHECK_PASSAGES,
    })
    rerankScores = Array.from(rerankRes.scores)
  } catch (e) {
    console.error(`[regen] client.rerank failed, fallback to in-script rerank: ${e.message}`)
    const modelDir = path.join(userDataDir, 'models', 'transformers')
    rerankScores = await rerankFallback(modelDir, modelManifest.rerank, RERANK_SELFCHECK_QUERY, RERANK_SELFCHECK_PASSAGES)
  }

  console.log('// === paste below into electron/inference/epSelfCheck.js ===')
  console.log('const EMBED_REFERENCE_VECTOR_CPU =', JSON.stringify(Array.from(embedRes.vectors[0])))
  console.log('const RERANK_REFERENCE_LOGITS_CPU =', JSON.stringify(rerankScores))

  await shutdown()
}

main().catch((e) => { console.error(e); process.exit(1) })
