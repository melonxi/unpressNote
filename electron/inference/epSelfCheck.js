const EMBED_SELFCHECK_TEXT = 'bge-m3 self-check 中文 fixture 2026'
const RERANK_SELFCHECK_QUERY = 'self-check query 自检'
const RERANK_SELFCHECK_PASSAGES = [
  '与查询高度相关的中文段落',
  'completely unrelated english passage',
]

const EMBED_COSINE_THRESHOLD = 0.999
const RERANK_ABS_DIFF_THRESHOLD = 5e-3

// 由 scripts/regen-ep-selfcheck-reference.js 生成
const EMBED_REFERENCE_VECTOR_CPU = []   // length === embed dim (bge-m3 = 1024)
const RERANK_REFERENCE_LOGITS_CPU = []  // length === RERANK_SELFCHECK_PASSAGES.length

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) && !(a instanceof Float32Array)) return 0
  if (a.length !== b.length || a.length === 0) return 0
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  return denom === 0 ? 0 : dot / denom
}

function compareEmbedSelfCheck(actual, ref) {
  const cosine = cosineSimilarity(actual, ref)
  return { pass: cosine >= EMBED_COSINE_THRESHOLD, cosine }
}

function compareRerankSelfCheck(actual, ref) {
  if (!Array.isArray(actual) || !Array.isArray(ref) || actual.length !== ref.length) {
    return { pass: false, maxAbsDiff: Infinity }
  }
  let maxAbsDiff = 0
  for (let i = 0; i < actual.length; i += 1) {
    const d = Math.abs(actual[i] - ref[i])
    if (d > maxAbsDiff) maxAbsDiff = d
  }
  return { pass: maxAbsDiff <= RERANK_ABS_DIFF_THRESHOLD, maxAbsDiff }
}

function hasReferenceData() {
  return EMBED_REFERENCE_VECTOR_CPU.length > 0 && RERANK_REFERENCE_LOGITS_CPU.length > 0
}

module.exports = {
  EMBED_SELFCHECK_TEXT,
  RERANK_SELFCHECK_QUERY,
  RERANK_SELFCHECK_PASSAGES,
  EMBED_COSINE_THRESHOLD,
  RERANK_ABS_DIFF_THRESHOLD,
  EMBED_REFERENCE_VECTOR_CPU,
  RERANK_REFERENCE_LOGITS_CPU,
  cosineSimilarity,
  compareEmbedSelfCheck,
  compareRerankSelfCheck,
  hasReferenceData,
}
