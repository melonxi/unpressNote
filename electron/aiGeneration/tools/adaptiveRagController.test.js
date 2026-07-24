const test = require('node:test')
const assert = require('node:assert/strict')

const { runEvidenceGatedSearch } = require('./adaptiveRagController')

function makeDeps(overrides = {}) {
  const calls = { performRAG: [], standalone: [], expand: [], generate: [] }
  const ragVector = {
    lastRetrievalTrace: overrides.trace || null,
    async performRAG(queries, k, noteId, options = {}) {
      calls.performRAG.push({ queries, k, noteId, options })
      const next = Array.isArray(overrides.results) ? overrides.results.shift() : overrides.results
      return next || []
    },
  }
  return {
    calls,
    input: {
      question: '原始问题',
      k: 5,
      explicitNoteId: null,
      noteIdHint: null,
      ragVector,
      getHistory: () => [],
      generate: async ({ messages }) => {
        calls.generate.push(messages)
        return overrides.generateResult || { text: '{"label":"enough","confidence":0.8,"reason":"ok","missingAspects":[],"followUpQueries":[]}' }
      },
      standaloneQuery: async ({ question }) => {
        calls.standalone.push(question)
        return { rewritten: overrides.rewritten || question }
      },
      expandQuery: async ({ question }) => {
        calls.expand.push(question)
        return { queries: overrides.expandedQueries || [question] }
      },
      toEvidenceList: (results) => results.map(([doc, score], index) => ({
        citationId: index + 1,
        noteId: doc.metadata.noteId,
        chunkId: doc.metadata.chunkId,
        headingPath: doc.metadata.headingPath || [],
        preview: doc.pageContent.slice(0, 80),
        content: doc.pageContent,
        score,
      })),
      getNoteTitle: (id) => id,
      getLastTrace: () => ragVector.lastRetrievalTrace,
    },
  }
}

function doc(text, metadata = {}) {
  return [{ pageContent: text, metadata: { noteId: 'n1', chunkId: 'c1', ...metadata } }, 0.1]
}

function strongTrace() {
  return {
    retriever: 'multi-query',
    candidates: [
      { rank: 1, rerankScore: 9, rerankSignals: { tokenOverlap: 0.5, headingOverlap: 0.3, exactPhrase: 1 } },
      { rank: 2, rerankScore: 3, rerankSignals: { tokenOverlap: 0.1, headingOverlap: 0.1, exactPhrase: 0 } },
    ],
  }
}

test('confident enough returns without fallback or readiness judge', async () => {
  const deps = makeDeps({
    trace: strongTrace(),
    rewritten: 'RAG embeddingModel embeddingDim',
    results: [[
      doc('RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。', { chunkId: 'c1' }),
      doc('index-profile.json 会校验 embeddingModel 和 embeddingDim。', { chunkId: 'c2' }),
    ]],
  })
  deps.input.ragVector.lastRetrievalTrace = strongTrace()

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.finalLabel, 'enough')
  assert.equal(result.readiness.answerPolicy, 'answer_from_evidence')
  assert.equal(result.readiness.fallbackAction, 'none')
  assert.equal(result.readiness.judgeCalls, 0)
  assert.equal(deps.calls.performRAG.length, 1)
  assert.equal(deps.calls.generate.length, 0)
  assert.equal(result.adaptiveTrace.stages.length, 1)
})

test('empty evidence returns no_evidence without fallback or judge', async () => {
  const deps = makeDeps({ results: [[]] })
  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.finalLabel, 'no_evidence')
  assert.equal(result.readiness.answerPolicy, 'abstain_no_evidence')
  assert.equal(result.readiness.fallbackAction, 'abstain')
  assert.equal(result.readiness.judgeCalls, 0)
  assert.equal(deps.calls.performRAG.length, 1)
})

test('query_mismatch runs one second search with follow-up queries and preserves context default', async () => {
  const deps = makeDeps({
    results: [
      [doc('citation 相关内容', { chunkId: 'wrong' })],
      [doc('embeddingDim 是 1024。', { chunkId: 'right' })],
    ],
    generateResult: {
      text: JSON.stringify({
        label: 'query_mismatch',
        confidence: 0.8,
        reason: 'missing term',
        missingAspects: ['embeddingDim'],
        followUpQueries: ['embeddingDim rag_vectors'],
      }),
    },
  })

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.fallbackAction, 'second-search')
  assert.equal(deps.calls.performRAG.length, 2)
  assert.deepEqual(deps.calls.performRAG[1].queries, ['embeddingDim rag_vectors'])
  assert.equal(Object.prototype.hasOwnProperty.call(deps.calls.performRAG[0].options, 'expandContext'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(deps.calls.performRAG[1].options, 'expandContext'), false)
})

test('ranking_uncertain runs one cross-rerank fallback', async () => {
  const closeTrace = {
    retriever: 'multi-query',
    candidates: [
      { rank: 1, rerankScore: 4.1, rerankSignals: { tokenOverlap: 0.3, headingOverlap: 0.1, exactPhrase: 0 } },
      { rank: 2, rerankScore: 4.0, rerankSignals: { tokenOverlap: 0.25, headingOverlap: 0.1, exactPhrase: 0 } },
    ],
  }
  const deps = makeDeps({
    trace: closeTrace,
    results: [
      [doc('index-profile.json 相关。', { chunkId: 'c1' }), doc('旧索引相关。', { chunkId: 'c2' })],
      [doc('index-profile.json 拒绝复用旧索引。', { chunkId: 'c3' })],
    ],
    generateResult: {
      text: JSON.stringify({ label: 'ranking_uncertain', confidence: 0.7, reason: 'close ranks', missingAspects: [], followUpQueries: [] }),
    },
  })
  deps.input.ragVector.lastRetrievalTrace = closeTrace

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.fallbackAction, 'cross-rerank')
  assert.equal(deps.calls.performRAG.length, 2)
  assert.equal(deps.calls.performRAG[1].options.rerankStrategyName, 'cross-encoder')
  assert.equal(Object.prototype.hasOwnProperty.call(deps.calls.performRAG[1].options, 'expandContext'), false)
})

test('second search still query_mismatch demotes to no_evidence and abstains', async () => {
  const deps = makeDeps({
    results: [
      [doc('citation 相关内容', { chunkId: 'wrong' })],
      [doc('依然离题的内容', { chunkId: 'still-wrong' })],
    ],
    generateResult: {
      text: JSON.stringify({
        label: 'query_mismatch',
        confidence: 0.6,
        reason: 'subject absent after retry',
        missingAspects: ['embeddingDim'],
        followUpQueries: ['embeddingDim rag_vectors'],
      }),
    },
  })

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.initialLabel, 'query_mismatch')
  assert.equal(result.readiness.fallbackAction, 'second-search')
  assert.equal(result.readiness.finalLabel, 'no_evidence')
  assert.equal(result.readiness.answerPolicy, 'abstain_no_evidence')
  assert.equal(deps.calls.performRAG.length, 2)
})

test('fallback retrieval failure returns conservative evidence when initial evidence exists', async () => {
  const deps = makeDeps({
    results: [[doc('初始证据存在。', { chunkId: 'c1' })]],
    generateResult: {
      text: JSON.stringify({ label: 'query_mismatch', confidence: 0.7, reason: 'retry', missingAspects: [], followUpQueries: ['retry query'] }),
    },
  })
  deps.input.ragVector.performRAG = async (queries, k, noteId, options = {}) => {
    deps.calls.performRAG.push({ queries, k, noteId, options })
    if (deps.calls.performRAG.length === 2) throw new Error('retrieval down')
    return [doc('初始证据存在。', { chunkId: 'c1' })]
  }

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.finalLabel, 'query_mismatch')
  assert.equal(result.readiness.answerPolicy, 'answer_supported_parts_only')
  assert.equal(result.adaptiveTrace.stages[1].fallbackError, 'retrieval down')
})

test('adaptive trace records prepare mode and stage timings', async () => {
  const deps = makeDeps({
    trace: strongTrace(),
    rewritten: 'RAG embeddingModel embeddingDim',
    results: [[
      doc('RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。', { chunkId: 'c1' }),
      doc('index-profile.json 会校验 embeddingModel 和 embeddingDim。', { chunkId: 'c2' }),
    ]],
  })
  deps.input.ragVector.lastRetrievalTrace = strongTrace()
  deps.input.question = '短'
  // Injectables report skipped=true so prepare mode is skip-all.
  deps.input.standaloneQuery = async ({ question }) => ({ rewritten: question, skipped: true })
  deps.input.expandQuery = async ({ question }) => ({ queries: [question], skipped: true })

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.adaptiveTrace.prepare.mode, 'skip-all')
  assert.equal(typeof result.adaptiveTrace.stageTimings.prepareMs, 'number')
  assert.equal(typeof result.adaptiveTrace.stageTimings.initialRetrievalMs, 'number')
  assert.equal(typeof result.adaptiveTrace.stageTimings.totalMs, 'number')
  assert.ok(result.adaptiveTrace.stageTimings.budgetMs > 0)
})

test('budget exhaustion skips fallback retrieval', async () => {
  let t = 0
  const deps = makeDeps({
    results: [[doc('citation 相关内容', { chunkId: 'wrong' })]],
    generateResult: {
      text: JSON.stringify({
        label: 'query_mismatch',
        confidence: 0.8,
        reason: 'missing term',
        missingAspects: ['embeddingDim'],
        followUpQueries: ['embeddingDim rag_vectors'],
      }),
    },
  })
  deps.input.budgetMs = 80
  deps.input.now = () => {
    const value = t
    t += 25
    return value
  }

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.budgetAbortedFallback, true)
  assert.equal(deps.calls.performRAG.length, 1)
  assert.ok(
    result.readiness.fallbackAction === 'second-search'
    || result.readiness.fallbackAction === 'cross-rerank',
  )
  assert.ok(result.adaptiveTrace.warnings.some((w) => w.label === 'fallback-budget'))
  assert.equal(result.readiness.strategy, 'heuristic')
})

test('wall-clock deadline aborts an in-flight retrieval and propagates signal', async () => {
  const deps = makeDeps({ results: [[]] })
  let receivedSignal = null
  deps.input.budgetMs = 20
  deps.input.ragVector.performRAG = async (_queries, _k, _noteId, options = {}) => {
    receivedSignal = options.signal
    return new Promise((resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(options.signal.reason), { once: true })
    })
  }

  await assert.rejects(
    () => runEvidenceGatedSearch(deps.input),
    (error) => error?.name === 'TimeoutError',
  )
  assert.equal(receivedSignal?.aborted, true)
})

test('with dialog history, prepare uses at most one combined generate for rewrite+expand', async () => {
  const deps = makeDeps({
    trace: strongTrace(),
    results: [[
      doc('RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。', { chunkId: 'c1' }),
      doc('index-profile.json 会校验 embeddingModel 和 embeddingDim。', { chunkId: 'c2' }),
    ]],
  })
  deps.input.ragVector.lastRetrievalTrace = strongTrace()
  deps.input.question = '那 embeddingDim 具体是多少呢？请结合配置说明一下'
  deps.input.getHistory = () => [
    { role: 'user', content: 'RAG 的 embedding 模型是什么？' },
    { role: 'assistant', content: 'bge-m3。' },
  ]
  deps.input.generate = async ({ messages }) => {
    deps.calls.generate.push(messages)
    // Combined prepare path asks for rewritten+expansions JSON first.
    const system = messages?.[0]?.content || ''
    if (system.includes('检索查询准备助手')) {
      return {
        text: JSON.stringify({
          rewritten: 'RAG embeddingModel embeddingDim',
          expansions: ['RAG embeddingDim 取值', 'embeddingDim index-profile'],
        }),
      }
    }
    return {
      text: JSON.stringify({
        label: 'enough',
        confidence: 0.9,
        reason: 'ok',
        missingAspects: [],
        followUpQueries: [],
      }),
    }
  }
  // If sequential path is used incorrectly, these throw.
  deps.input.standaloneQuery = async () => {
    throw new Error('standalone should not run when combined succeeds')
  }
  deps.input.expandQuery = async () => {
    throw new Error('expand should not run when combined succeeds')
  }

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.adaptiveTrace.prepare.mode, 'combined')
  assert.equal(result.adaptiveTrace.prepare.generateCalls, 1)
  assert.equal(result.rewrittenQuery, 'RAG embeddingModel embeddingDim')
  assert.ok(result.expandedQueries.length >= 2)
  assert.equal(result.readiness.finalLabel, 'enough')
})
