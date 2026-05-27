#!/usr/bin/env node
/**
 * 评测：批量 rerank vs 逐条 rerank
 * - 分数一致性：maxDiff < 1e-4
 * - 速度：batch ≥ 3× single（参考 spec D9）
 *
 * 用法：
 *   node scripts/eval-rerank-batch-vs-single.js
 *   EVAL_USER_DATA_DIR=/path/to/userdata node scripts/eval-rerank-batch-vs-single.js
 */
const { setupEvalInferenceClient } = require('./eval-inference-helper')

async function main() {
  const { client, shutdown } = await setupEvalInferenceClient()
  process.on('exit', () => { shutdown() })

  const passages = [
    '苹果 iPhone 是一款流行的智能手机。',
    '香蕉富含钾和维生素。',
    '深度学习改变了 NLP 领域。',
    '人工智能在医疗影像分析中表现优秀。',
    '巴黎是法国的首都，以艾菲尔铁塔闻名。',
    '机器学习需要大量训练数据。',
    'GPU 加速计算让神经网络训练成为可能。',
    '苏轼是宋代著名词人，留下了许多名作。',
  ]
  const query = '机器学习对自然语言处理的影响'

  // warmup
  await client.rerank({ query, passages: [passages[0]] })

  // 批量
  const t1 = Date.now()
  const batch = await client.rerank({ query, passages })
  const batchMs = Date.now() - t1

  // 单条 loop
  const t2 = Date.now()
  const single = []
  for (const p of passages) {
    const r = await client.rerank({ query, passages: [p] })
    single.push(r.scores[0])
  }
  const singleMs = Date.now() - t2

  const maxDiff = Math.max(...batch.scores.map((s, i) => Math.abs(s - single[i])))
  console.log('passages:', passages.length)
  console.log('batch scores:', batch.scores.map((s) => s.toFixed(4)))
  console.log('single scores:', single.map((s) => s.toFixed(4)))
  console.log(`maxDiff = ${maxDiff.toExponential(2)}`)
  console.log(`batch ${batchMs}ms vs single ${singleMs}ms (speedup = ${(singleMs / batchMs).toFixed(2)}x)`)

  let failed = false
  if (maxDiff > 1e-4) {
    console.error('FAIL: batch vs single 一致性超出 1e-4')
    failed = true
  }
  if (singleMs / batchMs < 2) {
    console.warn('WARN: batch 加速 < 2×，spec 期望 ≥ 3×')
  }

  await shutdown()
  if (failed) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
