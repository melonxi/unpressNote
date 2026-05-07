#!/usr/bin/env node
/**
 * Downloads BAAI/bge-reranker-base ONNX (int8 quantized) into
 * resources/transformers/, ready to be picked up by electron-builder
 * via extraResources packaging.
 *
 * Usage:
 *   node scripts/download-reranker-model.js
 */
const path = require('node:path')
const fs = require('node:fs/promises')

async function main() {
  const targetDir = path.join(__dirname, '..', 'resources', 'transformers')
  await fs.mkdir(targetDir, { recursive: true })

  const transformers = await import('@xenova/transformers')
  const { env, AutoTokenizer, AutoModelForSequenceClassification } = transformers

  env.allowRemoteModels = true
  env.allowLocalModels = false
  env.cacheDir = targetDir

  const modelId = 'Xenova/bge-reranker-base'
  console.log(`Downloading ${modelId} (int8 quantized) into ${targetDir} ...`)
  await AutoTokenizer.from_pretrained(modelId)
  await AutoModelForSequenceClassification.from_pretrained(modelId, { quantized: true })
  console.log('Done.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
