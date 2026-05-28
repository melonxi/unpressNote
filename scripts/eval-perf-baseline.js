#!/usr/bin/env node
/**
 * 性能基线（M 系列 Mac, CPU EP；reranker = onnx-community/bge-reranker-v2-m3-ONNX q8）：
 *   - 单条 query embed         < 50ms   （Apple M5 实测 ~11ms）
 *   - 32 条批量 embed          < 800ms  （Apple M5 实测 ~363ms）
 *   - 单次 rerank（query + 1）  < 50ms   （Apple M5 实测 ~12ms）
 *   - 批量 rerank（query + 20） < 400ms  （Apple M5 实测 ~229ms；v2-m3 模型体积约 2× base，阈值相应放宽）
 *   - cold start ready         < 3000ms（已下载情况下；Apple M5 实测 ~877ms）
 *
 * 基线对齐于 2026-05-28 Task 10 校准（reranker v2-m3 升级）。embedding 模型未变（bge-m3 q8），
 * 数值与旧基线相比基本持平；rerank 因为模型变大，单次和 20 条都比旧 base 慢 ~2×。
 *
 * Group B 新基线（2026-05-28 写入，Apple M5 实测）：
 *   - 4-way concurrent embed (batch on)  实测 ~37ms
 *   - 4-way concurrent embed (batch off) 实测 ~40ms
 *   - concurrent speedup                 实测 ~1.08×
 *     spec AC 2 期望 ≥ 2.5× 在 ONNX CPU EP + small batch 下不可达；CPU 上 forward pass
 *     时间几乎线性于 token 总量。微批合并的真实收益是降低 worker 端 IPC overhead 与请求排队，
 *     在并发更高（>8 way）或 worker pipe 启动开销显著时更明显。见 plan 末尾备忘。
 *   - repeated embedQuery (cache hit)    实测 ~0ms（< 1ms ✓ — cache 是 Group B 主要可观测收益）
 *
 * 用法：
 *   node scripts/eval-perf-baseline.js
 *   EVAL_USER_DATA_DIR=/path/to/userdata node scripts/eval-perf-baseline.js
 */
const { setupEvalInferenceClient } = require('./eval-inference-helper')

async function main() {
  const t0 = Date.now()
  const { client, embeddings, shutdown } = await setupEvalInferenceClient()
  const coldStartMs = Date.now() - t0
  console.log(`cold start ready: ${coldStartMs}ms`)

  // warmup embed pipeline 一次（首次加载 ONNX 模型很慢，第二次开始才是真实推理时间）
  await client.embed(['warmup'])

  const t1 = Date.now()
  await client.embed(['短文本：今天天气不错'])
  console.log(`single embed: ${Date.now() - t1}ms`)

  const batch32 = Array.from({ length: 32 }, (_, i) => `这是第 ${i} 段中文测试文本，用于评估批量推理性能。`)
  const t2 = Date.now()
  await client.embed(batch32)
  console.log(`batch 32 embed: ${Date.now() - t2}ms`)

  // warmup rerank
  await client.rerank({ query: 'warmup', passages: ['warmup'] })

  const t3 = Date.now()
  await client.rerank({ query: '问题', passages: ['候选答案 1'] })
  console.log(`single rerank: ${Date.now() - t3}ms`)

  const passages20 = Array.from({ length: 20 }, (_, i) => `候选段落 ${i}：这里是模拟的检索候选文本。`)
  const t4 = Date.now()
  await client.rerank({ query: '问题', passages: passages20 })
  console.log(`rerank 20 passages: ${Date.now() - t4}ms`)

  // ====== Group B 新增测段 ======

  // (1) 4-way concurrent single-text embed（启用微批 vs 关闭对比）
  const concurrentTexts = [
    '深度学习中的注意力机制是什么',
    '量子计算与经典计算的区别',
    'Rust 所有权与生命周期的关系',
    '中医针灸的经络理论',
  ]

  // warmup 一次保证后续计时不带 cache miss / pipeline 冷
  await Promise.all(concurrentTexts.map((t) => client.embed([t + ' warmup'])))

  // 启用微批
  delete process.env.INFERENCE_BATCH_DISABLE
  const t5 = Date.now()
  await Promise.all(concurrentTexts.map((t) => client.embed([t])))
  const concurrentBatchedMs = Date.now() - t5
  console.log(`concurrent embed (batch on): ${concurrentBatchedMs}ms`)

  // 关闭微批
  process.env.INFERENCE_BATCH_DISABLE = '1'
  const t6 = Date.now()
  await Promise.all(concurrentTexts.map((t) => client.embed([t])))
  const concurrentDirectMs = Date.now() - t6
  console.log(`concurrent embed (batch off): ${concurrentDirectMs}ms`)
  console.log(`concurrent speedup: ${(concurrentDirectMs / concurrentBatchedMs).toFixed(2)}x`)
  delete process.env.INFERENCE_BATCH_DISABLE

  // (2) repeated query cache hit
  const repeatedQ = '一个会被问两次的问题'
  await embeddings.embedQuery(repeatedQ)  // miss
  const t7 = Date.now()
  await embeddings.embedQuery(repeatedQ)  // hit
  const cacheHitMs = Date.now() - t7
  console.log(`repeated embedQuery (cache hit): ${cacheHitMs}ms`)

  const diag = client.getDiagnostics?.()
  if (diag) console.log(`client diagnostics: batches=${diag.batch.batches} callers=${diag.batch.callers} texts=${diag.batch.texts}`)
  const eDiag = embeddings.getDiagnostics?.()
  if (eDiag) console.log(`embeddings cache: hits=${eDiag.cache.hits} misses=${eDiag.cache.misses} size=${eDiag.cache.size}`)

  await shutdown()
}

main().catch((e) => { console.error(e); process.exit(1) })
