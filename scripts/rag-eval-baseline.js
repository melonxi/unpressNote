#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const { validateQuestions } = require('./rag-eval-retrieval-lib')

const baselinePath = path.join(__dirname, '..', 'docs', 'rag', 'eval', 'baseline-questions.json')

function readQuestions(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8')
  return JSON.parse(raw)
}

function main() {
  const questions = readQuestions(baselinePath)
  validateQuestions(questions)

  console.log(`RAG baseline questions: ${questions.length}`)
  console.log(`Ready for retrieval evaluation: ${questions.length}`)
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
