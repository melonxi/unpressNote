const DEFAULT_MODEL_ID = 'onnx-community/bge-reranker-v2-m3-ONNX'

function createCrossEncoderScoreFn({ inferenceClient = null } = {}) {
  let client = inferenceClient
  function getClient() {
    if (!client) client = require('../../inference/inferenceClient').getInferenceClient()
    return client
  }
  return async function scoreFn({ query, passage, passages }) {
    const list = Array.isArray(passages) ? passages : [passage]
    const { scores } = await getClient().rerank({ query, passages: list })
    if (Array.isArray(passages)) return scores
    return Number.isFinite(scores?.[0]) ? scores[0] : 0
  }
}

module.exports = {
  DEFAULT_MODEL_ID,
  createCrossEncoderScoreFn,
}
