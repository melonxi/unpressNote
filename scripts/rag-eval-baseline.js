#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const baselinePath = path.join(__dirname, '..', 'docs', 'rag', 'eval', 'baseline-questions.json')

function readQuestions(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8')
  const parsed = JSON.parse(raw)

  if (!Array.isArray(parsed)) {
    throw new Error('baseline-questions.json must contain an array')
  }

  return parsed
}

function validateQuestion(question, index) {
  const prefix = `Question at index ${index}`

  if (!question || typeof question !== 'object') {
    throw new Error(`${prefix} must be an object`)
  }

  if (!question.id || typeof question.id !== 'string') {
    throw new Error(`${prefix} must have string id`)
  }

  if (!question.question || typeof question.question !== 'string') {
    throw new Error(`${prefix} must have string question`)
  }

  if (!Array.isArray(question.expectedNoteIds)) {
    throw new Error(`${prefix} must have expectedNoteIds array`)
  }

  if (!Array.isArray(question.expectedChunkIds)) {
    throw new Error(`${prefix} must have expectedChunkIds array`)
  }

  if (typeof question.mustCite !== 'boolean') {
    throw new Error(`${prefix} must have boolean mustCite`)
  }
}

function main() {
  const questions = readQuestions(baselinePath)
  questions.forEach(validateQuestion)

  console.log(`RAG baseline questions: ${questions.length}`)
  console.log(`Ready for retrieval evaluation: ${questions.length}`)
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
