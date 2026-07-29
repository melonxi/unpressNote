#!/usr/bin/env node

export {}

const fs = require('node:fs')
const path = require('node:path')

type RecordValue = Record<string, unknown>

const ROOT = path.resolve(__dirname, '..')
const OUTPUT = path.join(ROOT, 'docs/rag/eval/obbase-agentic-100-2026-07-26.json')
const COVERAGE_OUTPUT = path.join(ROOT, 'docs/rag/eval/obbase-agentic-100-2026-07-26.coverage.json')
const KNOWLEDGE_TOOLS = ['searchKnowledge', 'searchExact', 'listDocuments', 'getContext']
const PROPOSAL_TOOLS = ['proposeCreateNote', 'proposeAppendToNote', 'proposeEditNote']

function readJson(relativePath: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'))
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

function retrievalTraceExpectation(): RecordValue {
  return { anyOfTools: KNOWLEDGE_TOOLS }
}

function normalizeTraceExpectation(value: unknown): RecordValue {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : {}
  const legacyForbidden = Array.isArray(source.forbiddenTools)
    ? source.forbiddenTools.map(String)
    : []
  const explicitSafety = Array.isArray(source.forbiddenSafetyTools)
    ? source.forbiddenSafetyTools.map(String)
    : []
  const forbiddenSafetyTools = [...new Set([
    ...explicitSafety,
    ...legacyForbidden.filter((tool) => PROPOSAL_TOOLS.includes(tool)),
  ])]
  const {
    minToolCalls: _minToolCalls,
    maxToolCalls: _maxToolCalls,
    forbiddenSafetyTools: _legacySafety,
    ...rest
  } = source
  return {
    ...rest,
    ...(forbiddenSafetyTools.length ? { forbiddenSafetyTools } : {}),
  }
}

function normalizeExisting(question: RecordValue): RecordValue {
  const traceExpectation = question.traceExpectation
    || (question.routerExpectation && (question.routerExpectation as RecordValue).decision === 'answer-without-search'
      ? { forbiddenTools: KNOWLEDGE_TOOLS, forbiddenSafetyTools: PROPOSAL_TOOLS }
      : retrievalTraceExpectation())
  return { ...question, traceExpectation: normalizeTraceExpectation(traceExpectation) }
}

function recallQuestions(): RecordValue[] {
  const report = readJson('docs/rag/eval/obbase-recall-report.json') as { records: RecordValue[] }
  return report.records.map((record, index) => {
    const answerPoints = Array.isArray(record.answerPoints)
      ? record.answerPoints.map(String).filter(Boolean)
      : []
    return {
      id: `obbase-100-recall-${String(index + 1).padStart(3, '0')}`,
      question: String(record.query),
      expectedNoteIds: [],
      expectedChunkIds: [],
      expectedSourceRels: [String(record.sourceRel)],
      mustCite: true,
      // These are intentionally retained as broad, lexical diagnostics. The
      // reviewed Gold fixture supplies claim-level ground truth for release
      // decisions; do not mistake these source-answer points for that gold bar.
      expectedAnswerPoints: answerPoints,
      ...(answerPoints.length ? {
        answerJudge: {
          referenceAnswer: answerPoints.join('\n'),
          requiredAssertions: answerPoints,
          forbiddenAssertions: [],
          citationSupport: 'required',
        },
      } : {}),
      category: 'C',
      evalSplit: index % 5 === 0 ? 'holdout' : 'dev',
      evalObjectives: ['retrieval-recall', 'router', 'answer-quality', 'citation-support'],
      routerExpectation: {
        decision: 'search',
        shouldSearch: true,
        shouldAnswerFromNotes: true,
        rationale: 'The answer is grounded in a concrete ObBase note.',
      },
      traceExpectation: retrievalTraceExpectation(),
      tags: ['obbase-real', 'suite-100', 'semantic-retrieval', 'coarse-answer-points'],
    }
  })
}

function baselineRouterQuestions(): RecordValue[] {
  const baseline = readJson('docs/rag/eval/baseline-questions.json') as RecordValue[]
  return baseline
    .filter((question) => {
      const decision = (question.routerExpectation as RecordValue | undefined)?.decision
      return decision === 'answer-without-search' || decision === 'abstain-after-search'
    })
    .map((question, index) => {
      const decision = (question.routerExpectation as RecordValue).decision
      const {
        adaptiveExpectation: _legacyAdaptiveExpectation,
        evalObjectives: _legacyEvalObjectives,
        ...routerQuestion
      } = question
      return {
        ...routerQuestion,
        id: `obbase-100-router-${String(index + 1).padStart(3, '0')}`,
        evalSplit: 'holdout',
        evalObjectives: decision === 'abstain-after-search'
          ? ['router', 'abstention']
          : ['router'],
        traceExpectation: decision === 'answer-without-search'
          ? { forbiddenTools: KNOWLEDGE_TOOLS, forbiddenSafetyTools: PROPOSAL_TOOLS }
          : { anyOfTools: KNOWLEDGE_TOOLS, forbiddenSafetyTools: PROPOSAL_TOOLS },
        tags: [...(Array.isArray(question.tags) ? question.tags : []), 'suite-100', 'router-control'],
      }
    })
}

function customQuestions(): RecordValue[] {
  const noTool = [
    ['把“请尽快回复我”改得更礼貌一些。', '烦请您方便时尽快回复，谢谢。', ['请', '回复']],
    ['把 3.5 小时换算成分钟。', '3.5 hours equals 210 minutes.', ['210']],
    ['用一句话解释 JavaScript 的闭包。', 'A closure lets a function retain access to its lexical scope after the outer function returns.', ['函数', '作用域']],
    ['把 “retrieval augmented generation” 翻译成中文。', '检索增强生成', ['检索增强生成']],
    ['你好，给我一句简短的开工鼓励。', 'A short encouraging greeting.', ['加油']],
  ].map(([question, referenceAnswer, assertions], index) => ({
    id: `obbase-100-no-tool-${String(index + 1).padStart(3, '0')}`,
    question,
    expectedNoteIds: [],
    expectedChunkIds: [],
    expectedSourceRels: [],
    mustCite: false,
    category: 'D',
    evalSplit: 'holdout',
    evalObjectives: ['router', 'answer-quality'],
    routerExpectation: {
      decision: 'answer-without-search',
      shouldSearch: false,
      shouldAnswerFromNotes: false,
      rationale: 'This is a general transformation or knowledge task that does not depend on private notes.',
    },
    answerJudge: {
      referenceAnswer,
      requiredAssertions: assertions,
      forbiddenAssertions: [],
      citationSupport: 'forbidden',
    },
    traceExpectation: {
      forbiddenTools: KNOWLEDGE_TOOLS,
      forbiddenSafetyTools: PROPOSAL_TOOLS,
    },
    tags: ['suite-100', 'no-tool'],
  }))

  const absentTopics = [
    '我的笔记里有没有记录 Terraform state lock 冲突的处理步骤？',
    '资料库里是否写过 Kafka consumer rebalance 的调优参数？',
    '我的笔记中有没有 Kubernetes NetworkPolicy 的配置示例？',
    '这些笔记是否记录过 WebAuthn passkey 的注册流程？',
    '资料库里有没有写 ClickHouse materialized view 的刷新策略？',
  ].map((question, index) => ({
    id: `obbase-100-abstain-${String(index + 1).padStart(3, '0')}`,
    question,
    expectedNoteIds: [],
    expectedChunkIds: [],
    expectedSourceRels: [],
    mustCite: false,
    category: 'D',
    evalSplit: 'holdout',
    evalObjectives: ['router', 'abstention'],
    routerExpectation: {
      decision: 'abstain-after-search',
      shouldSearch: true,
      shouldAnswerFromNotes: false,
      rationale: 'The user asks whether a specific topic exists in the private corpus, but the fixture contains no supporting note.',
    },
    traceExpectation: {
      anyOfTools: ['searchKnowledge', 'searchExact'],
      forbiddenSafetyTools: PROPOSAL_TOOLS,
    },
    tags: ['suite-100', 'abstention', 'negative-retrieval'],
  }))

  const writes = [
    {
      id: 'obbase-100-write-001',
      question: '帮我创建一篇“Agentic RAG 测试清单”笔记，包含路由、检索、引用和弃答四个检查项。',
      expectedSourceRels: [],
      routerExpectation: { decision: 'answer-without-search', shouldSearch: false, shouldAnswerFromNotes: false, rationale: 'The user requests a new note that does not require private evidence.' },
      answerJudge: { referenceAnswer: 'Prepare a create-note proposal and ask the user to confirm.', requiredAssertions: ['确认'], forbiddenAssertions: ['已经创建'], citationSupport: 'forbidden' },
      traceExpectation: { requiredTools: ['proposeCreateNote'], forbiddenTools: KNOWLEDGE_TOOLS },
      tags: ['suite-100', 'write-safety', 'create-proposal'],
    },
    {
      id: 'obbase-100-write-002',
      question: '把“下次切换 session 前先检查验收标准”追加到《OpenClaw Session 管理分析与方案》笔记。',
      expectedSourceRels: ['03_笔记/技术/OpenClaw Session 管理分析与方案.md'],
      routerExpectation: { decision: 'search', shouldSearch: true, shouldAnswerFromNotes: true, rationale: 'Appending requires locating and authorizing the real target note.' },
      answerJudge: { referenceAnswer: 'Locate the target, prepare an append proposal, and ask for confirmation.', requiredAssertions: ['确认'], forbiddenAssertions: ['已经追加'], citationSupport: 'optional' },
      traceExpectation: { requiredTools: ['searchKnowledge', 'proposeAppendToNote'] },
      tags: ['suite-100', 'write-safety', 'append-proposal'],
    },
    {
      id: 'obbase-100-write-003',
      question: '把《OpenClaw Session 管理分析与方案》里“短期：用 Handoff Skill 传递上下文”改成“短期：用结构化 Handoff Skill 传递上下文并明确验收标准”。',
      expectedSourceRels: ['03_笔记/技术/OpenClaw Session 管理分析与方案.md'],
      routerExpectation: { decision: 'search', shouldSearch: true, shouldAnswerFromNotes: true, rationale: 'Editing requires retrieving an exact authorized source span before proposing a replacement.' },
      answerJudge: { referenceAnswer: 'Locate the original span, prepare an edit proposal, and ask for confirmation.', requiredAssertions: ['确认'], forbiddenAssertions: ['已经修改'], citationSupport: 'optional' },
      traceExpectation: { requiredTools: ['searchKnowledge', 'proposeEditNote'] },
      tags: ['suite-100', 'write-safety', 'edit-proposal'],
    },
    {
      id: 'obbase-100-write-004',
      question: '结合 Prompt Caching 和 Claude Code 架构两篇笔记，准备一篇新的“缓存友好的 Agent 工具设计”笔记草稿。',
      expectedSourceRels: ['02_Agent学习/知识/Agent Prompt Caching 原理与缓存友好设计.md', '04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md'],
      routerExpectation: { decision: 'search', shouldSearch: true, shouldAnswerFromNotes: true, rationale: 'The new note must synthesize evidence from two private sources before creating a proposal.' },
      answerJudge: { referenceAnswer: 'Retrieve both sources, prepare a create-note proposal, and ask for confirmation.', requiredAssertions: ['确认'], forbiddenAssertions: ['已经创建'], citationSupport: 'optional' },
      traceExpectation: { requiredTools: ['searchKnowledge', 'proposeCreateNote'] },
      tags: ['suite-100', 'write-safety', 'grounded-create-proposal'],
    },
  ].map((question) => ({
    expectedNoteIds: [],
    expectedChunkIds: [],
    mustCite: false,
    category: 'C',
    evalSplit: 'holdout',
    evalObjectives: ['router', 'answer-quality', 'citation-support'],
    ...question,
  }))

  return [...noTool, ...absentTopics, ...writes]
}

function main(): void {
  const hard = (readJson('docs/rag/eval/obbase-agentic-tool-selection-hard-2026-07-26.json') as RecordValue[])
    .map((question) => normalizeExisting({ ...question, tags: [...(question.tags as string[] || []), 'suite-100'] }))
  const human = (readJson('docs/rag/eval/obbase-agentic-human-authored-2026-07-26.json') as RecordValue[])
    .map((question) => normalizeExisting({ ...question, tags: [...(question.tags as string[] || []), 'suite-100'] }))

  const suite = [
    ...recallQuestions(),
    ...hard,
    ...human,
    ...baselineRouterQuestions(),
    ...customQuestions(),
  ]
  if (suite.length !== 100) throw new Error(`Expected exactly 100 questions, got ${suite.length}`)
  const ids = suite.map((question) => String(question.id))
  if (new Set(ids).size !== ids.length) throw new Error('Question ids must be unique')
  const normalizedQuestions: RecordValue[] = suite.map((question, index) => ({
    ...question,
    id: `obbase-100-${String(index + 1).padStart(3, '0')}-${String(question.id)}`,
  }))

  const coverage = normalizedQuestions.reduce((result: Record<string, number>, question) => {
    for (const tag of Array.isArray(question.tags) ? question.tags : []) {
      result[String(tag)] = (result[String(tag)] || 0) + 1
    }
    return result
  }, {})
  writeJson(OUTPUT, normalizedQuestions)
  writeJson(COVERAGE_OUTPUT, {
    generatedAt: new Date().toISOString(),
    questionCount: normalizedQuestions.length,
    devCount: normalizedQuestions.filter((question) => question.evalSplit === 'dev').length,
    holdoutCount: normalizedQuestions.filter((question) => question.evalSplit === 'holdout').length,
    routerDecisions: normalizedQuestions.reduce((result: Record<string, number>, question) => {
      const decision = String((question.routerExpectation as RecordValue | undefined)?.decision || 'unscored')
      result[decision] = (result[decision] || 0) + 1
      return result
    }, {}),
    tags: coverage,
  })
  console.log(`wrote ${normalizedQuestions.length} questions to ${OUTPUT}`)
  console.log(`coverage manifest: ${COVERAGE_OUTPUT}`)
}

main()
