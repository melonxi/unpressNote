const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  getCategory,
  validateQuestions,
} = require('./rag-eval-retrieval-lib')

const baselinePath = path.join(__dirname, '..', 'docs', 'rag', 'eval', 'baseline-questions.json')

function readBaselineQuestions() {
  return JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
}

function countByCategory(questions) {
  const counts = new Map()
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
