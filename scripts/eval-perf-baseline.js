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
 * 用法：
 *   node scripts/eval-perf-baseline.js
 *   EVAL_USER_DATA_DIR=/path/to/userdata node scripts/eval-perf-baseline.js
 */
const { setupEvalInferenceClient } = require('./eval-inference-helper')

async function main() {
  const t0 = Date.now()
  const { client, shutdown } = await setupEvalInferenceClient()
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

  await shutdown()
}

main().catch((e) => { console.error(e); process.exit(1) })
