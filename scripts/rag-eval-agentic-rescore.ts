#!/usr/bin/env node

export {}

const fs = require('node:fs')
const path = require('node:path')

const {
  aggregateAgenticGates,
  evaluateQuestionResult,
  renderAgenticSummaryMd,
} = require('./rag-eval-agentic-lib.ts')
const {
  aggregateAgentTrace,
  evaluateAgentTrace,
} = require('./rag-eval-agentic-trace.ts')

type RecordValue = Record<string, unknown>

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : {}
}

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function write(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
}

function rescoreMode(question: RecordValue, previousMode: RecordValue): RecordValue {
  const trace = asRecord(previousMode.trace)
  if (!Object.keys(trace).length) return previousMode

  const toolCalls = Array.isArray(trace.toolCalls) ? trace.toolCalls : []
  const rescored = evaluateQuestionResult({
    question,
    modeResult: {
      answer: trace.answer,
      evidence: trace.evidence,
      toolCalls,
      latencyMs: previousMode.latencyMs,
      usage: previousMode.usage,
      citationValidation: {
        citationIds: previousMode.citationIds,
        invalidCitationIds: previousMode.invalidCitationIds,
      },
      readiness: previousMode.readiness,
      adaptiveTrace: previousMode.adaptiveTrace,
    },
    ...(asRecord(previousMode.answerQuality).llmJudge !== undefined
      ? { llmJudge: asRecord(previousMode.answerQuality).llmJudge }
      : {}),
  }) as RecordValue

  return {
    ...rescored,
    toolCalls: previousMode.toolCalls,
    traceQuality: evaluateAgentTrace({
      expectation: asRecord(question.traceExpectation),
      toolCalls,
      timedOut: trace.timedOut === true,
      finishReason: trace.finishReason,
    }),
    trace,
  }
}

function main(): void {
  const sourceReportPath = required('AIDOC_AGENTIC_SOURCE_REPORT')
  const questionsPath = required('AIDOC_RAG_EVAL_QUESTIONS')
  const outputReportPath = required('AIDOC_AGENTIC_RESCORED_REPORT')
  const outputSummaryPath = required('AIDOC_AGENTIC_RESCORED_SUMMARY')
  const source = asRecord(readJson(sourceReportPath))
  const questionsValue = readJson(questionsPath)
  if (!Array.isArray(questionsValue)) throw new Error('Question fixture must be a JSON array')
  const questionsById = new Map(
    questionsValue.map((question) => {
      const record = asRecord(question)
      return [String(record.id || ''), record] as const
    }),
  )
  const sourceEntries = Array.isArray(source.perQuestion) ? source.perQuestion : []
  const perQuestion = sourceEntries.map((value) => {
    const previous = asRecord(value)
    const question = questionsById.get(String(previous.id || ''))
    if (!question) throw new Error(`Question ${String(previous.id || '')} is missing from fixture`)
    const modes = asRecord(previous.modes)
    return {
      ...previous,
      category: question.category ?? previous.category,
      evalSplit: question.evalSplit ?? previous.evalSplit,
      evalObjectives: question.evalObjectives ?? previous.evalObjectives,
      question: question.question ?? previous.question,
      modes: Object.fromEntries(
        Object.entries(modes).map(([name, mode]) => [
          name,
          rescoreMode(question, asRecord(mode)),
        ]),
      ),
    }
  })
  const generatedAt = new Date().toISOString()
  const summary = aggregateAgenticGates(perQuestion)
  const traceSummary = aggregateAgentTrace(perQuestion)
  const report = {
    ...source,
    generatedAt,
    rescoredFrom: path.resolve(sourceReportPath),
    questionFixture: path.resolve(questionsPath),
    perQuestion,
    summary,
    traceSummary,
  }
  write(outputReportPath, `${JSON.stringify(report, null, 2)}\n`)
  write(outputSummaryPath, `${renderAgenticSummaryMd({ generatedAt, perQuestion, summary })}\n`)
  console.log(`rescored ${perQuestion.length} questions without model calls`)
  console.log(`report: ${path.resolve(outputReportPath)}`)
  console.log(`summary: ${path.resolve(outputSummaryPath)}`)
}

main()
