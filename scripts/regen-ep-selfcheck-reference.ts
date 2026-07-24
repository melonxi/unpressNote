#!/usr/bin/env node
/**
 * 用 CPU EP 跑一次 epSelfCheck fixture，输出可粘回 epSelfCheck.ts 的常量。
 *
 * 用法:
 *   npm run eval:regen-ep-ref
 *   EVAL_USER_DATA_DIR=/path/to/userdata npm run eval:regen-ep-ref
 *
 * 前置：需要 ensureReady 已下载好当前 manifest 的模型权重（用 scripts/eval-inference-helper.ts 同款流程）。
 *
 * Note: reranker execution is CPU-only; CoreML is disabled for the current ONNX reranker.
 * This script should normally run on CPU to refresh the CPU reference constants.
 */
import { setupEvalInferenceClient } from './eval-inference-helper'
import {
  EMBED_SELFCHECK_TEXT,
  RERANK_SELFCHECK_QUERY,
  RERANK_SELFCHECK_PASSAGES,
} from '../electron/inference/epSelfCheck'

async function main() {
  const { client, shutdown } = await setupEvalInferenceClient()

  const embedRes = await client.embed([EMBED_SELFCHECK_TEXT])
  const rerankRes = await client.rerank({
    query: RERANK_SELFCHECK_QUERY,
    passages: RERANK_SELFCHECK_PASSAGES,
  })
  const rerankScores = Array.from(rerankRes.scores)

  console.log('// === paste below into electron/inference/epSelfCheck.ts ===')
  console.log('const EMBED_REFERENCE_VECTOR_CPU =', JSON.stringify(Array.from(embedRes.vectors[0])))
  console.log('const RERANK_REFERENCE_LOGITS_CPU =', JSON.stringify(rerankScores))

  await shutdown()
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1 })
