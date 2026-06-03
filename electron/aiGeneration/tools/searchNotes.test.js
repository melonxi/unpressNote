const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')

const {
  buildSearchNotesTool,
  deriveDeterministicQueryHints,
  extractMustPreserveTerms,
  TOOL_DESCRIPTION,
} = require('./searchNotes')

const passthroughTool = (def) => def

function makeRagVector(performRAG = async () => []) {
  return { performRAG }
}

function makeStubs(overrides = {}) {
  return {
    standaloneQuery: overrides.standaloneQuery
      ?? (async ({ question }) => ({ rewritten: question })),
    expandQuery: overrides.expandQuery
      ?? (async ({ question }) => ({ queries: [question, `${question} 的同义改写`] })),
    toEvidenceList: overrides.toEvidenceList
      ?? ((results) => results.map(([doc, score], idx) => ({
        citationId: idx + 1,
        noteId: doc.metadata?.noteId ?? '',
        chunkId: doc.metadata?.chunkId ?? `chunk-${idx}`,
        preview: String(doc.pageContent || '').slice(0, 60),
        content: String(doc.pageContent || ''),
        score,
      }))),
    generate: overrides.generate ?? (async () => ({ text: 'noop' })),
    getHistory: overrides.getHistory ?? (() => []),
  }
}

test('searchNotes happy path: rewrites + expands + retrieves + shapes evidence', async () => {
  const calls = { performRAG: null, standalone: null, expand: null }

  const stubs = makeStubs({
    standaloneQuery: async (opts) => {
      calls.standalone = opts
      return { rewritten: '改写后的问题' }
    },
    expandQuery: async (opts) => {
      calls.expand = opts
      return { queries: ['改写后的问题', '同义改写 1', '同义改写 2'] }
    },
  })

  const ragVector = makeRagVector(async (queries, k, noteId) => {
    calls.performRAG = { queries, k, noteId }
    return [
      [{ pageContent: '笔记 A 的内容', metadata: { noteId: 'n1', chunkId: 'n1::0' } }, 0.1],
      [{ pageContent: '笔记 B 的内容', metadata: { noteId: 'n2', chunkId: 'n2::0' } }, 0.2],
    ]
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool,
    z,
    ragVector,
    ...stubs,
    noteIdHint: null,
    env: { AIDOC_RAG_ADAPTIVE_DISABLE: '1' },
  })

  const result = await tool.execute({ query: '原始问题', k: 5 })

  assert.equal(calls.standalone.question, '原始问题')
  assert.equal(calls.expand.question, '改写后的问题')
  assert.deepEqual(calls.performRAG.queries, ['改写后的问题', '同义改写 1', '同义改写 2'])
  assert.equal(calls.performRAG.k, 5)
  assert.equal(calls.performRAG.noteId, null)

  assert.equal(result.rewrittenQuery, '改写后的问题')
  assert.deepEqual(result.expandedQueries, ['改写后的问题', '同义改写 1', '同义改写 2'])
  assert.equal(result.count, 2)
  assert.equal(result.status, 'evidence_found')
  assert.match(result.instruction, /直接支撑/)
  assert.match(result.instruction, /不要引用.*只是相关/)
  assert.match(result.instruction, /有效.*citationId/)
  assert.match(result.instruction, /方括号/)
  assert.match(result.instruction, /不要用.*①/)
  assert.match(result.instruction, /精确.*术语/)
  assert.match(result.instruction, /字段名/)
  assert.match(result.instruction, /配置.*key/)
  assert.match(result.instruction, /约束.*短语/)
  assert.match(result.instruction, /逐字/)
  assert.match(result.instruction, /绝对不要/)
  assert.match(result.instruction, /分别.*显式/)
  assert.match(result.instruction, /合并概括/)
  assert.match(result.instruction, /等式/)
  assert.match(result.instruction, /必须/)
  assert.match(result.instruction, /只能/)
  assert.match(result.instruction, /完整短语/)
  assert.match(result.instruction, /短词/)
  assert.match(result.instruction, /不要用同义改写替代/)
  assert.equal(result.evidence[0].noteId, 'n1')
  assert.equal(result.evidence[1].noteId, 'n2')
  assert.equal(result.evidence[0].citationId, 1)
  assert.equal(result.evidence[1].citationId, 2)
  assert.equal(result.evidence[0].localId, 1)
  assert.equal(result.evidence[1].localId, 2)
})

test('deriveDeterministicQueryHints adds local RAG exact-term hints for model reuse and boundary queries', () => {
  assert.deepEqual(
    deriveDeterministicQueryHints('模型换了就别拿旧库凑数'),
    ['index-profile.json embeddingModel embeddingDim 拒绝复用旧索引'],
  )
  assert.deepEqual(
    deriveDeterministicQueryHints('边界 chunk 的邻块扩展为什么只能补存在的那个方向？'),
    ['windowN = 1 边界 chunk 只能补入存在的那个邻块 headingPath 必须完全相等 避免跨 section'],
  )
  assert.deepEqual(
    deriveDeterministicQueryHints('为什么只命中填充段落三还不一定足够回答 small-to-big 默认约束？'),
    ['填充段落三 windowN = 1 headingPath 必须完全相等 跨块 maxExpandedTokens = 1200'],
  )
})

test('searchNotes tool description does not encourage same-question repair loops', () => {
  assert.match(TOOL_DESCRIPTION, /readiness/)
  assert.match(TOOL_DESCRIPTION, /新的子问题/)
  assert.match(TOOL_DESCRIPTION, /多部分/)
  assert.match(TOOL_DESCRIPTION, /one `searchNotes` call/)
  assert.doesNotMatch(TOOL_DESCRIPTION, /multiple times/)
  assert.doesNotMatch(TOOL_DESCRIPTION, /first call returns insufficient/)
})

test('searchNotes appends deterministic query hints after generated expansions', async () => {
  const stubs = makeStubs({
    standaloneQuery: async ({ question }) => ({ rewritten: question }),
    expandQuery: async ({ question }) => ({ queries: [question] }),
  })
  let receivedQueries = null
  const ragVector = makeRagVector(async (queries) => {
    receivedQueries = queries
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  await tool.execute({ query: '模型换了就别拿旧库凑数' })

  assert.deepEqual(receivedQueries, [
    '模型换了就别拿旧库凑数',
    'index-profile.json embeddingModel embeddingDim 拒绝复用旧索引',
  ])
})

test('searchNotes dedupes deterministic hints already returned by generated expansion', async () => {
  const hint = 'index-profile.json embeddingModel embeddingDim 拒绝复用旧索引'
  const stubs = makeStubs({
    standaloneQuery: async ({ question }) => ({ rewritten: question }),
    expandQuery: async ({ question }) => ({ queries: [question, hint] }),
  })
  let receivedQueries = null
  const ragVector = makeRagVector(async (queries) => {
    receivedQueries = queries
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  await tool.execute({ query: '模型换了就别拿旧库凑数' })

  assert.deepEqual(receivedQueries, ['模型换了就别拿旧库凑数', hint])
})

test('extractMustPreserveTerms keeps exact fields, equality constraints, and strong local phrases', () => {
  const terms = extractMustPreserveTerms([
    {
      content: [
        'contentHash 用来判断 chunk 内容是否变化，未变化的 chunk 可以避免重复计算 embedding。',
        '安全边界是 headingPath 必须完全相等，避免跨 section 混入无关上下文。',
        '默认 windowN = 1，maxExpandedTokens = 1200。',
        'index-profile.json 记录 embeddingModel 和 embeddingDim，不一致时拒绝复用旧索引。',
        '这里只命中单块，所以需要跨块证据。',
        '小 chunk 负责找准，大上下文负责讲全。',
        'PointCov(expectedAnswerPoints)答案要点覆盖率。',
        '边界 chunk 的邻块扩展为什么只能补存在的那个方向？只能补入存在的那个邻块。',
      ].join('\n'),
    },
  ])

  assert.ok(terms.includes('contentHash'))
  assert.ok(terms.includes('windowN = 1'))
  assert.ok(terms.includes('maxExpandedTokens = 1200'))
  assert.ok(terms.includes('index-profile.json'))
  assert.ok(terms.includes('embeddingModel'))
  assert.ok(terms.includes('embeddingDim'))
  assert.ok(terms.includes('避免重复计算 embedding'))
  assert.ok(terms.includes('headingPath 必须完全相等'))
  assert.ok(terms.includes('避免跨 section'))
  assert.ok(terms.includes('拒绝复用旧索引'))
  assert.ok(terms.includes('跨块'))
  assert.ok(terms.includes('小 chunk 负责找准'))
  assert.ok(terms.includes('大上下文负责讲全'))
  assert.ok(terms.includes('答案要点'))
  assert.ok(terms.includes('只能补入存在的那个邻块'))
})

test('searchNotes returns mustPreserveTerms and names them in evidence instruction', async () => {
  const stubs = makeStubs()
  const ragVector = makeRagVector(async () => [
    [{
      pageContent: '默认 windowN = 1。安全边界是 headingPath 必须完全相等，避免跨 section 混入无关上下文。',
      metadata: { noteId: 'n1', chunkId: 'n1::0' },
    }, 0.1],
  ])

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  const result = await tool.execute({ query: 'small-to-big 默认约束是什么？' })

  assert.ok(result.mustPreserveTerms.includes('windowN = 1'))
  assert.ok(result.mustPreserveTerms.includes('headingPath 必须完全相等'))
  assert.ok(result.mustPreserveTerms.includes('避免跨 section'))
  assert.match(result.instruction, /mustPreserveTerms/)
  assert.match(result.instruction, /windowN = 1/)
  assert.match(result.instruction, /headingPath 必须完全相等/)
})

test('searchNotes: citationId is globally monotonic across multiple tool calls', async () => {
  const stubs = makeStubs()
  const ragVector = makeRagVector(async () => [
    [{ pageContent: 'hit', metadata: { noteId: 'n', chunkId: 'n::0' } }, 0.1],
    [{ pageContent: 'hit2', metadata: { noteId: 'n', chunkId: 'n::1' } }, 0.2],
  ])

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })

  const first = await tool.execute({ query: 'q1' })
  const second = await tool.execute({ query: 'q2' })

  assert.deepEqual(first.evidence.map((e) => e.citationId), [1, 2])
  assert.deepEqual(second.evidence.map((e) => e.citationId), [3, 4])
  assert.deepEqual(second.evidence.map((e) => e.localId), [1, 2])
})

test('searchNotes: standaloneQuery failure falls back to original query', async () => {
  const stubs = makeStubs({
    standaloneQuery: async () => { throw new Error('boom') },
    expandQuery: async ({ question }) => ({ queries: [question] }),
  })
  let receivedQueries = null
  const ragVector = makeRagVector(async (queries) => {
    receivedQueries = queries
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  const result = await tool.execute({ query: '原始问题' })

  assert.deepEqual(receivedQueries, ['原始问题'])
  assert.equal(result.rewrittenQuery, '原始问题')
})

test('searchNotes: expandQuery failure falls back to single rewritten query', async () => {
  const stubs = makeStubs({
    standaloneQuery: async () => ({ rewritten: '独立化的问题' }),
    expandQuery: async () => { throw new Error('expand boom') },
  })
  let receivedQueries = null
  const ragVector = makeRagVector(async (queries) => {
    receivedQueries = queries
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  const result = await tool.execute({ query: '原始问题' })

  assert.deepEqual(receivedQueries, ['独立化的问题'])
  assert.deepEqual(result.expandedQueries, ['独立化的问题'])
})

test('searchNotes: no evidence returns explicit no-evidence instruction', async () => {
  const stubs = makeStubs()
  const ragVector = makeRagVector(async () => [])

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  const result = await tool.execute({ query: '我的笔记里有没有写过 Postgres VACUUM 参数怎么调？' })

  assert.equal(result.count, 0)
  assert.deepEqual(result.evidence, [])
  assert.equal(result.status, 'no_evidence')
  assert.match(result.instruction, /没有在.*笔记.*找到/)
  assert.match(result.instruction, /不要.*通用知识/)
})

test('searchNotes: explicit noteId in args overrides noteIdHint', async () => {
  const stubs = makeStubs()
  let receivedNoteId = null
  const ragVector = makeRagVector(async (_q, _k, noteId) => {
    receivedNoteId = noteId
    return []
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool, z, ragVector, ...stubs,
    noteIdHint: 'hint-note',
  })
  await tool.execute({ query: 'q', noteId: 'explicit-note' })

  assert.equal(receivedNoteId, 'explicit-note')
})

test('searchNotes: no args.noteId falls back to noteIdHint', async () => {
  const stubs = makeStubs()
  let receivedNoteId = null
  const ragVector = makeRagVector(async (_q, _k, noteId) => {
    receivedNoteId = noteId
    return []
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool, z, ragVector, ...stubs,
    noteIdHint: 'hint-note',
  })
  await tool.execute({ query: 'q' })

  assert.equal(receivedNoteId, 'hint-note')
})

test('searchNotes: invalid k coerces to default 5', async () => {
  const stubs = makeStubs()
  let receivedK = null
  const ragVector = makeRagVector(async (_q, k) => {
    receivedK = k
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })

  await tool.execute({ query: 'q' })
  assert.equal(receivedK, 5)

  await tool.execute({ query: 'q', k: 0 })
  assert.equal(receivedK, 5)

  await tool.execute({ query: 'q', k: 7 })
  assert.equal(receivedK, 7)
})

test('searchNotes: throws on missing required deps', () => {
  assert.throws(() => buildSearchNotesTool({}), /requires a `tool` factory/)
  assert.throws(
    () => buildSearchNotesTool({ tool: passthroughTool }),
    /requires zod/,
  )
  assert.throws(
    () => buildSearchNotesTool({ tool: passthroughTool, z }),
    /requires a ragVector/,
  )
})

test('searchNotes adaptive path returns readiness and adaptiveTrace', async () => {
  const stubs = makeStubs({
    standaloneQuery: async ({ question }) => ({ rewritten: question }),
    expandQuery: async ({ question }) => ({ queries: [question] }),
  })
  const ragVector = {
    lastRetrievalTrace: {
      retriever: 'multi-query',
      candidates: [
        { rank: 1, rerankScore: 9, rerankSignals: { tokenOverlap: 0.5, headingOverlap: 0.3, exactPhrase: 1 } },
        { rank: 2, rerankScore: 3, rerankSignals: { tokenOverlap: 0.1, headingOverlap: 0.1, exactPhrase: 0 } },
      ],
    },
    async performRAG(queries, k, noteId, options) {
      assert.equal(Object.prototype.hasOwnProperty.call(options || {}, 'expandContext'), false)
      return [
        [{ pageContent: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。', metadata: { noteId: 'n1', chunkId: 'c1' } }, 0.1],
        [{ pageContent: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。', metadata: { noteId: 'n1', chunkId: 'c2' } }, 0.2],
      ]
    },
  }

  const tool = buildSearchNotesTool({
    tool: passthroughTool,
    z,
    ragVector,
    ...stubs,
    getLastTrace: () => ragVector.lastRetrievalTrace,
    env: {},
  })

  const result = await tool.execute({ query: 'RAG embeddingModel embeddingDim' })

  assert.equal(result.readiness.finalLabel, 'enough')
  assert.equal(result.readiness.answerPolicy, 'answer_from_evidence')
  assert.equal(result.readiness.judgeCalls, 0)
  assert.equal(result.adaptiveTrace.policy, 'evidence-gated-v1')
  assert.equal(result.status, 'evidence_found')
})

test('searchNotes kill switch uses pre-adaptive baseline path without readiness fields', async () => {
  const stubs = makeStubs()
  let callCount = 0
  const ragVector = makeRagVector(async () => {
    callCount += 1
    return [[{ pageContent: 'baseline evidence', metadata: { noteId: 'n1', chunkId: 'c1' } }, 0.1]]
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool,
    z,
    ragVector,
    ...stubs,
    env: { AIDOC_RAG_ADAPTIVE_DISABLE: '1' },
  })

  const result = await tool.execute({ query: 'q' })

  assert.equal(callCount, 1)
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'readiness'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'adaptiveTrace'), false)
})

test('searchNotes conservative readiness prepends supported-parts instruction', async () => {
  const stubs = makeStubs({
    generate: async () => ({ text: JSON.stringify({ label: 'query_mismatch', confidence: 0.7, reason: 'missing', missingAspects: ['x'], followUpQueries: [] }) }),
  })
  const ragVector = makeRagVector(async () => [
    [{ pageContent: 'partial evidence', metadata: { noteId: 'n1', chunkId: 'c1' } }, 0.1],
  ])

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs, env: {} })
  const result = await tool.execute({ query: 'needs unknown x' })

  assert.equal(result.readiness.answerPolicy, 'answer_supported_parts_only')
  assert.match(result.instruction, /当前证据未被判定为完全充分/)
  assert.match(result.instruction, /只能回答证据直接支持的部分/)
})
