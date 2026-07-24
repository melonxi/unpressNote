import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildStageRetrievalDiagnostics,
  buildRetrievalDiagnostics,
  computeCoverageFromResults,
  buildObbaseMetadataCatalog,
  deriveObbaseDeterministicQueries,
  deriveObbaseMetadataCatalogQueries,
  deriveObbaseMetadataPrior,
  deriveObbaseQueryOnlyDeterministicQueries,
  makeImportedTitle,
  renderRealPipelineReportMd,
  rerankCandidatesWithObbaseMetadataPrior,
  searchObbaseMetadataCatalog,
  summarizeStageDiagnostics,
  summarizeKDiagnostics,
  summarizeRealPipelineRecall,
} from './obbase-real-pipeline-lib'

test('makeImportedTitle namespaces rel path for fixture notes', () => {
  assert.equal(
    makeImportedTitle('02_Agent学习/RAG 实战.md'),
    '[ObBase Eval] 02_Agent学习/RAG 实战.md',
  )
})

test('computeCoverageFromResults finds answer points in performRAG tuple results', () => {
  const coverage = computeCoverageFromResults(['rag_vectors', 'contentHash'], [
    [{ pageContent: 'LanceDB 表名是 rag_vectors。' }, 0.01],
    [{ pageContent: 'contentHash 用来跳过重复 embedding。' }, 0.02],
  ])

  assert.equal(coverage.score, 1)
  assert.deepEqual(coverage.found, ['rag_vectors', 'contentHash'])
  assert.deepEqual(coverage.missing, [])
})

test('computeCoverageFromResults ignores markdown wrappers around answer points', () => {
  const coverage = computeCoverageFromResults([
    '`init_chat_model` — 统一入口',
    '方式 1：`with_structured_output()`（推荐）',
    '**< 0.6** → FULL',
  ], [
    [{
      pageContent: [
        '## init_chat_model — 统一入口',
        '### 方式 1：with_structured_output()（推荐）',
        '< 0.6 → FULL',
      ].join('\n'),
    }, 0.01],
  ])

  assert.equal(coverage.score, 1)
  assert.deepEqual(coverage.missing, [])
})

test('deriveObbaseDeterministicQueries adds source path and answer point hints', () => {
  const queries = deriveObbaseDeterministicQueries({
    query: '决策1到底要不要改成结构化入参？我看报告说好像不需要？',
    sourceRel: '01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md',
    answerPoints: [
      '交叉验证结论：原文判断需修正。',
      '当前字符串方案可能更优，不急着改',
      '更简单的工具接口往往比更精确的 schema 效果更好。',
    ],
  })

  assert.equal(queries[0], '决策1到底要不要改成结构化入参？我看报告说好像不需要？')
  assert.ok(queries.length > 1)
  assert.ok(queries.some((query) => query.includes('validate_itinerary')))
  assert.ok(queries.some((query) => query.includes('决策文档交叉验证报告')))
  assert.ok(queries.some((query) => query.includes('交叉验证结论')))
  assert.equal(new Set(queries).size, queries.length)
})

test('deriveObbaseDeterministicQueries is bounded and returns only original query when hints are unavailable', () => {
  assert.deepEqual(
    deriveObbaseDeterministicQueries({ query: 'hello', sourceRel: '', answerPoints: [] }),
    ['hello'],
  )

  const queries = deriveObbaseDeterministicQueries({
    query: 'q',
    sourceRel: 'a/b/c/d/e/f/g/h/i.md',
    answerPoints: ['one', 'two', 'three', 'four', 'five', 'six'],
    maxQueries: 4,
  })
  assert.equal(queries.length, 4)
})

test('deriveObbaseQueryOnlyDeterministicQueries never uses source path or answer point hints', () => {
  const queries = deriveObbaseQueryOnlyDeterministicQueries({
    query: 'AgentLoop.run()的核心循环是怎么样的？上下文溢出怎么办？',
    sourceRel: '01_答案/秘密来源.md',
    answerPoints: ['标准答案关键词不应该进查询'],
  })

  assert.equal(queries[0], 'AgentLoop.run()的核心循环是怎么样的？上下文溢出怎么办？')
  assert.ok(queries.length > 1)
  assert.ok(queries.some((query) => query.includes('AgentLoop.run')))
  assert.ok(queries.some((query) => query.includes('上下文溢出')))
  assert.equal(queries.some((query) => query.includes('秘密来源')), false)
  assert.equal(queries.some((query) => query.includes('标准答案关键词')), false)
  assert.equal(new Set(queries).size, queries.length)
})

test('buildObbaseMetadataCatalog extracts structure terms without eval answers', () => {
  const rel = '02_Agent学习/AgentLoop.run 核心循环.md'
  const catalog = buildObbaseMetadataCatalog({
    imported: [{ noteId: 'note-agent-loop', rel }],
    corpus: [{
      rel,
      rawMarkdown: [
        '# AgentLoop.run 核心循环',
        '## 上下文溢出处理',
        '正文提到 `compressContext` 但这里不是答案标签。',
      ].join('\n'),
    }],
  })

  assert.equal(catalog.stats.noteCount, 1)
  assert.ok(catalog.entries.some((entry) => entry.term.includes('AgentLoop.run')))
  assert.ok(catalog.entries.some((entry) => entry.term.includes('上下文溢出处理')))
  assert.ok(catalog.entries.some((entry) => entry.term.includes('compressContext')))
  assert.equal(catalog.entries.some((entry) => entry.term.includes('标准答案关键词')), false)
})

test('searchObbaseMetadataCatalog ranks matching path and heading terms for a user query', () => {
  const matchingRel = '02_Agent学习/AgentLoop.run 核心循环.md'
  const catalog = buildObbaseMetadataCatalog({
    imported: [
      { noteId: 'note-agent-loop', rel: matchingRel },
      { noteId: 'note-noise', rel: '09_生活/咖啡萃取记录.md' },
    ],
    corpus: [
      {
        rel: matchingRel,
        rawMarkdown: '# AgentLoop.run 核心循环\n## 上下文溢出处理\n正文 `compressContext`',
      },
      {
        rel: '09_生活/咖啡萃取记录.md',
        rawMarkdown: '# 咖啡萃取记录\n## 温度和研磨度',
      },
    ],
  })

  const matches = searchObbaseMetadataCatalog({
    catalog,
    query: 'AgentLoop.run()的核心循环是怎么样的？上下文溢出怎么办？',
    maxEntries: 3,
  })

  assert.equal(matches.length, 3)
  assert.equal(matches[0].rel, matchingRel)
  assert.ok(matches.some((match) => match.term.includes('上下文溢出')))
  assert.equal(matches.some((match) => match.rel.includes('咖啡')), false)
})

test('searchObbaseMetadataCatalog treats Chinese numeric section labels as strong structure signals', () => {
  const rel = '01_项目/旅行Agent/Travel Agent 决策版.md'
  const catalog = buildObbaseMetadataCatalog({
    imported: [{ noteId: 'note-decisions', rel }],
    corpus: [{
      rel,
      rawMarkdown: [
        '# Travel Agent 决策版',
        '## 决策 3：仅改成结构化入参还不够',
        '## 决策 1：后续应把 validate_itinerary 改成参数级结构化入参',
      ].join('\n'),
    }],
  })

  const matches = searchObbaseMetadataCatalog({
    catalog,
    query: '决策1到底要不要改成结构化入参？',
    maxEntries: 2,
  })

  assert.match(matches[0].term, /决策 1/)
})

test('deriveObbaseMetadataCatalogQueries appends bounded structure-aware queries', () => {
  const rel = '02_Agent学习/AgentLoop.run 核心循环.md'
  const catalog = buildObbaseMetadataCatalog({
    imported: [{ noteId: 'note-agent-loop', rel }],
    corpus: [{
      rel,
      rawMarkdown: '# AgentLoop.run 核心循环\n## 上下文溢出处理\n正文 `compressContext`',
    }],
  })

  const result = deriveObbaseMetadataCatalogQueries({
    catalog,
    query: 'AgentLoop.run()的核心循环是怎么样的？上下文溢出怎么办？',
    maxQueries: 5,
  })

  assert.equal(result.queries[0], 'AgentLoop.run()的核心循环是怎么样的？上下文溢出怎么办？')
  assert.ok(result.queries.length > 1)
  assert.ok(result.queries.length <= 5)
  assert.ok(result.queries.some((query) => query.includes('AgentLoop.run')))
  assert.ok(result.queries.some((query) => query.includes('上下文溢出')))
  assert.equal(new Set(result.queries).size, result.queries.length)
  assert.ok(result.matches.length > 0)
})

test('deriveObbaseMetadataCatalogQueries keeps metadata expansions anchored to the original query', () => {
  const query = 'AgentLoop.run()的核心循环是怎么样的？上下文溢出怎么办？'
  const rel = '02_Agent学习/AgentLoop.run 核心循环.md'
  const catalog = buildObbaseMetadataCatalog({
    imported: [{ noteId: 'note-agent-loop', rel }],
    corpus: [{
      rel,
      rawMarkdown: '# AgentLoop.run 核心循环\n## 上下文溢出处理\n正文 `compressContext`',
    }],
  })

  const result = deriveObbaseMetadataCatalogQueries({ catalog, query, maxQueries: 5 })

  assert.ok(result.queries.length > 1)
  assert.ok(result.queries.slice(1).every((expandedQuery) => expandedQuery.startsWith(query)))
  assert.equal(result.queries.some((expandedQuery) => expandedQuery === '上下文溢出处理'), false)
})

test('deriveObbaseMetadataCatalogQueries skips generic matches without strong structure signals', () => {
  const query = '这个应用是怎么赚钱的？'
  const catalog = buildObbaseMetadataCatalog({
    imported: [
      { noteId: 'note-app', rel: '01_项目/由我日记/应用开发文档.md' },
      { noteId: 'note-ai', rel: '03_笔记/AI Engineer Roadmap.md' },
    ],
    corpus: [
      {
        rel: '01_项目/由我日记/应用开发文档.md',
        rawMarkdown: '# 应用开发文档\n## 项目概述\n## 商业模式',
      },
      {
        rel: '03_笔记/AI Engineer Roadmap.md',
        rawMarkdown: '# AI Engineer Roadmap\n## LLM 应用开发',
      },
    ],
  })

  const result = deriveObbaseMetadataCatalogQueries({ catalog, query })

  assert.deepEqual(result.queries, [query])
  assert.ok(result.matches.length > 0)
  assert.deepEqual(result.usedMatches, [])
})

test('deriveObbaseMetadataPrior builds note priors from strong structure matches', () => {
  const rel = '02_Agent学习/知识/nanobot-guides/README.md'
  const catalog = buildObbaseMetadataCatalog({
    imported: [{ noteId: 'note-agent-loop', rel }],
    corpus: [{
      rel,
      rawMarkdown: '# nanobot guides\n## AgentLoop.run 核心循环\n正文 `AgentLoop.run()` 调用 `_run_agent_loop()`。',
    }],
  })

  const prior = deriveObbaseMetadataPrior({
    catalog,
    query: 'AgentLoop.run()的核心循环是怎么样的？',
  })

  assert.ok(prior.usedMatches.length > 0)
  const notePrior = prior.notePriors.get('note-agent-loop')
  assert.ok(notePrior)
  assert.equal(notePrior.rel, rel)
  assert.ok(notePrior.confidence > 0)
})

test('deriveObbaseMetadataPrior ignores generic structure matches', () => {
  const query = '这个应用是怎么赚钱的？'
  const catalog = buildObbaseMetadataCatalog({
    imported: [{ noteId: 'note-ai', rel: '03_笔记/AI Engineer Roadmap.md' }],
    corpus: [{
      rel: '03_笔记/AI Engineer Roadmap.md',
      rawMarkdown: '# AI Engineer Roadmap\n## LLM 应用开发',
    }],
  })

  const prior = deriveObbaseMetadataPrior({ catalog, query })

  assert.deepEqual(prior.usedMatches, [])
  assert.equal(prior.notePriors.size, 0)
})

test('deriveObbaseMetadataPrior ignores question phrasing and keeps code-like title matches', () => {
  const sourceRel = '01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md'
  const decoys = Array.from({ length: 10 }, (_, index) => ({
    rel: `01_项目/旅行Agent/interview/decoy-${index}.md`,
    noteId: `decoy-${index}`,
    rawMarkdown: `# Decoy ${index}\n## Q：cancel 和 continue 有什么区别？\n正文。`,
  }))
  const catalog = buildObbaseMetadataCatalog({
    imported: [
      { noteId: 'source-note', rel: sourceRel },
      ...decoys.map((item) => ({ noteId: item.noteId, rel: item.rel })),
    ],
    corpus: [
      ...decoys.map(({ rel, rawMarkdown }) => ({ rel, rawMarkdown })),
      {
        rel: sourceRel,
        rawMarkdown: '# TravelPlanState plan phase flow\n## TravelPlanState 和 plan 的区别\n正文。',
      },
    ],
  })

  const prior = deriveObbaseMetadataPrior({
    catalog,
    query: 'TravelPlanState和plan有什么区别？',
  })

  assert.equal(prior.notePriors.has('source-note'), true)
  assert.equal([...prior.notePriors.keys()].some((noteId) => noteId.startsWith('decoy-')), false)
})

test('deriveObbaseMetadataPrior treats latin numbered sections as strong structure signals', () => {
  const rel = '01_项目/旅行Agent/2026-04-08-current-phase-prompts.md'
  const catalog = buildObbaseMetadataCatalog({
    imported: [{ noteId: 'phase-note', rel }],
    corpus: [{
      rel,
      rawMarkdown: [
        '# Current phase prompts',
        '## 子阶段 1 — brief',
        '## 子阶段 2 — candidate',
        '## 子阶段 3 — skeleton',
        '## 子阶段 4（仍属于 Phase 3）— lock',
      ].join('\n'),
    }],
  })

  const prior = deriveObbaseMetadataPrior({
    catalog,
    query: 'Phase 3有哪些子阶段？',
  })

  assert.equal(prior.notePriors.has('phase-note'), true)
  assert.ok(prior.usedMatches.some((match) => match.matchedTokens.includes('phase3')))
})

test('rerankCandidatesWithObbaseMetadataPrior promotes matching note and heading candidates', () => {
  const prior = {
    notePriors: new Map([
      ['source-note', {
        rel: 'docs/AgentLoop.md',
        confidence: 1,
        matchedTokens: ['agentloop.run', 'agentloop', 'run'],
        terms: ['AgentLoop.run 核心循环'],
      }],
    ]),
  }
  const candidates = [
    {
      rank: 1,
      pageContent: 'generic agent overview',
      metadata: { noteId: 'other-note', headingPath: ['Overview'], chunkId: 'other:1' },
    },
    {
      rank: 2,
      pageContent: 'AgentLoop.run 调用 run_llm_turn，然后执行工具批次。',
      metadata: { noteId: 'source-note', headingPath: ['AgentLoop.run 核心循环'], chunkId: 'source:1' },
    },
  ]

  const reranked = rerankCandidatesWithObbaseMetadataPrior({ candidates, prior })

  assert.equal(reranked[0].metadata.chunkId, 'source:1')
  assert.equal(reranked[0].metadataPrior.noteBoost > 0, true)
  assert.equal(reranked[0].metadataPrior.headingBoost > 0, true)
})

test('rerankCandidatesWithObbaseMetadataPrior preserves order when there is no prior', () => {
  const candidates = [
    { rank: 1, pageContent: 'first', metadata: { noteId: 'a', chunkId: 'a:1' } },
    { rank: 2, pageContent: 'second', metadata: { noteId: 'b', chunkId: 'b:1' } },
  ]

  const reranked = rerankCandidatesWithObbaseMetadataPrior({
    candidates,
    prior: { notePriors: new Map() },
  })

  assert.deepEqual(reranked.map((candidate) => candidate.metadata.chunkId), ['a:1', 'b:1'])
})

test('summarizeRealPipelineRecall reports rates and delta vs phase1', () => {
  const summary = summarizeRealPipelineRecall(
    [
      { cov: 1 },
      { cov: 1 },
      { cov: 0.5 },
      { cov: 0 },
    ],
    { phase1Summary: { fullRate: 0.5, mean: 0.55 } },
  )

  assert.equal(summary.count, 4)
  assert.equal(summary.full, 2)
  assert.equal(summary.partial, 1)
  assert.equal(summary.miss, 1)
  assert.equal(summary.fullRate, 0.5)
  assert.ok(Math.abs(summary.mean - 0.625) < 0.001)
  assert.equal(summary.deltaFullRate, 0)
  assert.equal(typeof summary.verdict, 'string')
})

test('buildRetrievalDiagnostics computes source hit and coverage across k cutoffs', () => {
  const relByNoteId = new Map([
    ['n-source', 'notes/source.md'],
    ['n-other', 'notes/other.md'],
  ])
  const results = [
    [{ pageContent: 'unrelated', metadata: { noteId: 'n-other', chunkId: 'other:1', headingPath: ['Other'], blockType: 'paragraph' } }, 0.9],
    [{ pageContent: 'alpha evidence', metadata: { noteId: 'n-source', chunkId: 'source:1', headingPath: ['Source'], blockType: 'paragraph' } }, 0.8],
    [{ pageContent: 'beta evidence', metadata: { noteId: 'n-source', chunkId: 'source:2', headingPath: ['Source'], blockType: 'paragraph' } }, 0.7],
  ]

  const diagnostics = buildRetrievalDiagnostics({
    answerPoints: ['alpha', 'beta'],
    results,
    sourceRel: 'notes/source.md',
    relByNoteId,
    kValues: [1, 2, 3],
  })

  assert.deepEqual(diagnostics.coverageByK['1'].found, [])
  assert.equal(diagnostics.coverageByK['2'].score, 0.5)
  assert.equal(diagnostics.coverageByK['3'].score, 1)
  assert.equal(diagnostics.sourceHitByK['1'], false)
  assert.equal(diagnostics.sourceHitByK['2'], true)
  assert.equal(diagnostics.sourceHitByK['3'], true)
  assert.deepEqual(diagnostics.topChunks.map((chunk) => chunk.rel), [
    'notes/other.md',
    'notes/source.md',
    'notes/source.md',
  ])
  assert.equal(diagnostics.topChunks[1].chunkId, 'source:1')
})

test('summarizeKDiagnostics reports full coverage and source hit rates per k', () => {
  const summary = summarizeKDiagnostics([
    {
      diagnostics: {
        coverageByK: {
          5: { score: 0 },
          10: { score: 1 },
        },
        sourceHitByK: { 5: false, 10: true },
      },
    },
    {
      diagnostics: {
        coverageByK: {
          5: { score: 1 },
          10: { score: 1 },
        },
        sourceHitByK: { 5: true, 10: true },
      },
    },
  ], [5, 10])

  assert.equal(summary['5'].fullRate, 0.5)
  assert.equal(summary['5'].sourceHitRate, 0.5)
  assert.equal(summary['10'].fullRate, 1)
  assert.equal(summary['10'].sourceHitRate, 1)
})

test('buildStageRetrievalDiagnostics computes coverage for each retrieval stage', () => {
  const relByNoteId = new Map([
    ['source', 'notes/source.md'],
    ['other', 'notes/other.md'],
  ])

  const stageDiagnostics = buildStageRetrievalDiagnostics({
    answerPoints: ['alpha', 'beta'],
    sourceRel: 'notes/source.md',
    relByNoteId,
    kValues: [1, 2],
    stages: {
      vector: [
        [{ pageContent: 'alpha', metadata: { noteId: 'source', chunkId: 'source:1' } }, 0.1],
        [{ pageContent: 'beta', metadata: { noteId: 'source', chunkId: 'source:2' } }, 0.2],
      ],
      keyword: [
        [{ pageContent: 'noise', metadata: { noteId: 'other', chunkId: 'other:1' } }, null],
      ],
      hybrid: [
        [{ pageContent: 'noise', metadata: { noteId: 'other', chunkId: 'other:1' } }, null],
        [{ pageContent: 'alpha beta', metadata: { noteId: 'source', chunkId: 'source:3' } }, 0.3],
      ],
      rerank: [
        [{ pageContent: 'alpha beta', metadata: { noteId: 'source', chunkId: 'source:3' } }, 0.3],
      ],
      final: [
        [{ pageContent: 'alpha beta expanded', metadata: { noteId: 'source', chunkId: 'source:3' } }, 0.3],
      ],
    },
  })

  assert.equal(stageDiagnostics.vector.coverageByK['1'].score, 0.5)
  assert.equal(stageDiagnostics.vector.coverageByK['2'].score, 1)
  assert.equal(stageDiagnostics.keyword.sourceHitByK['1'], false)
  assert.equal(stageDiagnostics.hybrid.sourceHitByK['2'], true)
  assert.equal(stageDiagnostics.rerank.coverageByK['1'].score, 1)
  assert.equal(stageDiagnostics.final.coverageByK['1'].score, 1)
})

test('summarizeStageDiagnostics reports source hit and coverage by stage', () => {
  const summary = summarizeStageDiagnostics([
    {
      stageDiagnostics: {
        vector: {
          coverageByK: { 5: { score: 1 } },
          sourceHitByK: { 5: true },
        },
        rerank: {
          coverageByK: { 5: { score: 0 } },
          sourceHitByK: { 5: false },
        },
      },
    },
    {
      stageDiagnostics: {
        vector: {
          coverageByK: { 5: { score: 0.5 } },
          sourceHitByK: { 5: true },
        },
        rerank: {
          coverageByK: { 5: { score: 1 } },
          sourceHitByK: { 5: true },
        },
      },
    },
  ], ['vector', 'rerank'], [5])

  assert.equal(summary.vector['5'].count, 2)
  assert.equal(summary.vector['5'].full, 1)
  assert.equal(summary.vector['5'].sourceHitRate, 1)
  assert.equal(summary.rerank['5'].fullRate, 0.5)
  assert.equal(summary.rerank['5'].sourceHitRate, 0.5)
})

test('renderRealPipelineReportMd includes verdict and distribution', () => {
  const markdown = renderRealPipelineReportMd({
    generatedAt: '2026-06-04T12:00:00.000Z',
    config: { corpusNotes: 115, importedNotes: 115, topK: 5 },
    summary: {
      count: 2,
      full: 1,
      partial: 1,
      miss: 0,
      fullRate: 0.5,
      mean: 0.75,
      deltaFullRate: 0.1,
      verdict: 'real pipeline improved slightly',
    },
    kDiagnostics: {
      5: { count: 2, full: 1, fullRate: 0.5, mean: 0.75, sourceHit: 1, sourceHitRate: 0.5 },
      10: { count: 2, full: 2, fullRate: 1, mean: 1, sourceHit: 2, sourceHitRate: 1 },
    },
    stageDiagnostics: {
      vector: {
        5: { count: 2, full: 1, fullRate: 0.5, mean: 0.5, sourceHit: 2, sourceHitRate: 1 },
      },
      rerank: {
        5: { count: 2, full: 1, fullRate: 0.5, mean: 0.75, sourceHit: 1, sourceHitRate: 0.5 },
      },
    },
    records: [
      {
        cov: 0.5,
        query: '什么是 rag_vectors',
        sourceRel: '02_Agent学习/RAG 实战.md',
        answerPoints: ['rag_vectors'],
        diagnostics: {
          sourceHitByK: { 5: false, 10: true },
          coverageByK: { 5: { score: 0.5 }, 10: { score: 1 } },
        },
      },
    ],
  })

  assert.match(markdown, /real pipeline improved slightly/)
  assert.match(markdown, /full coverage/)
  assert.match(markdown, /K Sweep Diagnostics/)
  assert.match(markdown, /sourceHit@10/)
  assert.match(markdown, /Stage Diagnostics/)
  assert.match(markdown, /\| vector \| 5 \| 50.0% \| 0.500 \| 100.0% /)
  assert.match(markdown, /\| 0.50 \| false \| true \| n\/a \| 什么是 rag_vectors/)
})
