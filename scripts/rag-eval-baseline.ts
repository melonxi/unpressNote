#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'

const { validateQuestions } = require('./rag-eval-retrieval-lib.ts') as {
  validateQuestions(questions: unknown): void
}

const baselinePath = path.join(__dirname, '..', 'docs', 'rag', 'eval', 'baseline-questions.json')

function readQuestions(filePath: string): unknown[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error(`Baseline question file ${filePath} must contain an array`)
  return parsed
}

function main(): void {
  const questions = readQuestions(baselinePath)
  validateQuestions(questions)

  console.log(`RAG baseline questions: ${questions.length}`)
  console.log(`Ready for retrieval evaluation: ${questions.length}`)
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
