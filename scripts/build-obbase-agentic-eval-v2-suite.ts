#!/usr/bin/env tsx

/**
 * Builds the V2 100-case execution fixture.
 *
 * The broad 100-case suite remains the regression surface.  Gold v1 only
 * overlays reviewed claim/evidence contracts and its intentional dev/holdout
 * split; it does not replace retrieval, router, latency, or safety coverage.
 */

import { validateQuestions } from './rag-eval-retrieval-lib'

export {}

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

type RecordValue = Record<string, unknown>

const ROOT = path.resolve(__dirname, '..')
const BROAD_FIXTURE = path.join(ROOT, 'docs/rag/eval/obbase-agentic-100-2026-07-26.json')
const GOLD_FIXTURE = path.join(ROOT, 'docs/rag/eval/obbase-agentic-gold-v1.json')
const OUTPUT = path.join(ROOT, 'docs/rag/eval/obbase-agentic-100-v2.json')
const MANIFEST_OUTPUT = path.join(ROOT, 'docs/rag/eval/obbase-agentic-100-v2.manifest.json')

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function readArray(filePath: string): RecordValue[] {
  const value = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown
  if (!Array.isArray(value)) throw new Error(`${filePath} must contain an array`)
  return value as RecordValue[]
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

function main(): void {
  const broadText = fs.readFileSync(BROAD_FIXTURE, 'utf8')
  const goldText = fs.readFileSync(GOLD_FIXTURE, 'utf8')
  const broad = readArray(BROAD_FIXTURE)
  const gold = readArray(GOLD_FIXTURE)
  if (broad.length !== 100) throw new Error(`Expected 100 broad questions, got ${broad.length}`)

  const broadIds = new Set(broad.map((question) => String(question.id)))
  const goldById = new Map<string, RecordValue>()
  for (const question of gold) {
    const id = String(question.id)
    if (!broadIds.has(id)) throw new Error(`Gold question ${id} is absent from broad fixture`)
    if (!question.groundTruth) throw new Error(`Gold question ${id} has no groundTruth contract`)
    if (goldById.has(id)) throw new Error(`Duplicate Gold question ${id}`)
    goldById.set(id, question)
  }

  const questions = broad.map((question) => {
    const goldQuestion = goldById.get(String(question.id))
    if (!goldQuestion) return question
    return {
      ...question,
      // Gold owns its split, because this is the split used during human
      // contract review and must not silently inherit the broad-suite split.
      evalSplit: goldQuestion.evalSplit,
      tags: [...new Set([...stringArray(question.tags), ...stringArray(goldQuestion.tags), 'eval-v2'])],
      groundTruth: goldQuestion.groundTruth,
    }
  })

  validateQuestions(questions)
  const splits = questions.reduce((result: Record<string, number>, question) => {
    const split = String(question.evalSplit || 'unspecified')
    result[split] = (result[split] || 0) + 1
    return result
  }, {})

  writeJson(OUTPUT, questions)
  writeJson(MANIFEST_OUTPUT, {
    schemaVersion: 1,
    purpose: 'V2 execution fixture: broad 100-case regression suite plus Gold v1 contracts',
    broadFixture: path.relative(ROOT, BROAD_FIXTURE),
    broadFixtureSha256: sha256(broadText),
    goldFixture: path.relative(ROOT, GOLD_FIXTURE),
    goldFixtureSha256: sha256(goldText),
    questions: questions.length,
    goldQuestions: gold.length,
    splits,
    goldReviewStatus: 'single-reviewed',
    releaseEligible: false,
    note: 'Gold metrics are diagnostic until each contract is independently promoted to approved.',
  })
  console.log(`ObBase Agentic Eval V2: ${questions.length} cases (${gold.length} Gold) → ${OUTPUT}`)
}

if (require.main === module) main()
