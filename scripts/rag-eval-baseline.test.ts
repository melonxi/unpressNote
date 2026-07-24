import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

const {
  getCategory,
  validateQuestions,
} = require('./rag-eval-retrieval-lib.ts')

const baselinePath = path.join(__dirname, '..', 'docs', 'rag', 'eval', 'baseline-questions.json')

interface BaselineQuestion {
  id: string
  evalSplit?: string
  relevanceJudgments?: unknown[]
  hardNegativeNoteIds?: unknown[]
  hardNegativeChunkIds?: unknown[]
  routerExpectation?: { decision?: string }
  answerJudge?: unknown
  evalObjectives?: string[]
}

function readBaselineQuestions(): BaselineQuestion[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error('baseline question fixture must be an array')
  return parsed as BaselineQuestion[]
}

function countByCategory(questions: BaselineQuestion[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const question of questions) {
    const category = getCategory(question)
    counts.set(category, (counts.get(category) || 0) + 1)
  }
  return counts
}

test('baseline golden set includes a hard coverage slice', () => {
  const questions = readBaselineQuestions()
  validateQuestions(questions)

  const counts = countByCategory(questions)
  assert.ok(questions.length >= 50, `expected at least 50 questions, got ${questions.length}`)
  assert.ok((counts.get('C') || 0) >= 6, `expected at least 6 C questions, got ${counts.get('C') || 0}`)
  assert.ok((counts.get('F') || 0) >= 8, `expected at least 8 F questions, got ${counts.get('F') || 0}`)
  assert.ok((counts.get('G') || 0) >= 7, `expected at least 7 G questions, got ${counts.get('G') || 0}`)
  assert.ok((counts.get('I') || 0) >= 5, `expected at least 5 I questions, got ${counts.get('I') || 0}`)

  const judged = questions.filter((question) => (
    Array.isArray(question.relevanceJudgments) && question.relevanceJudgments.length > 0
  ))
  const withHardNegative = questions.filter((question) => (
    (Array.isArray(question.hardNegativeNoteIds) && question.hardNegativeNoteIds.length > 0)
    || (Array.isArray(question.hardNegativeChunkIds) && question.hardNegativeChunkIds.length > 0)
  ))

  assert.ok(judged.length >= 16, `expected at least 16 questions with relevanceJudgments, got ${judged.length}`)
  assert.ok(withHardNegative.length >= 12, `expected at least 12 questions with hard negatives, got ${withHardNegative.length}`)
})

test('baseline golden set includes industrial validation slices', () => {
  const questions = readBaselineQuestions()
  validateQuestions(questions)

  const ids = new Set()
  for (const question of questions) {
    assert.equal(ids.has(question.id), false, `duplicate question id ${question.id}`)
    ids.add(question.id)
  }

  const holdout = questions.filter((question) => question.evalSplit === 'holdout')
  const router = questions.filter((question) => question.routerExpectation)
  const abstention = questions.filter((question) => question.routerExpectation?.decision === 'abstain-after-search')
  const answerJudge = questions.filter((question) => question.answerJudge)
  const objectives = new Set(questions.flatMap((question) => question.evalObjectives || []))

  assert.ok(questions.length >= 72, `expected at least 72 questions, got ${questions.length}`)
  assert.ok(holdout.length >= 20, `expected at least 20 holdout questions, got ${holdout.length}`)
  assert.ok(router.length >= 16, `expected at least 16 router questions, got ${router.length}`)
  assert.ok(abstention.length >= 2, `expected at least 2 abstention questions, got ${abstention.length}`)
  assert.ok(answerJudge.length >= 16, `expected at least 16 answerJudge questions, got ${answerJudge.length}`)
  for (const objective of [
    'retrieval-recall',
    'noise-ranking',
    'query-rewrite',
    'query-expansion',
    'context-expansion',
    'router',
    'abstention',
    'answer-quality',
    'citation-support',
  ]) {
    assert.equal(objectives.has(objective), true, `missing eval objective ${objective}`)
  }
})
