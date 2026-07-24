import assert from 'node:assert/strict'
import test from 'node:test'

import { runGroundedRetrieval } from './ipcClient'

test('runGroundedRetrieval forwards one plain request, filters progress, and cleans up listeners', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let request: Record<string, unknown> | null = null
  let unsubscribeCount = 0
  const progress: unknown[] = []
  let progressListener: ((payload: { requestId: string; phase: string }) => void) | null = null
  const capturedRequest = (): Record<string, unknown> => {
    if (!request) throw new Error('grounded request was not captured')
    return request
  }

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      electronAPI: {
        knowledgeRetrieval: {
          async grounded(payload: Record<string, unknown>) {
            request = payload
            const requestId = String(payload.requestId)
            progressListener?.({ requestId: 'another-request', phase: 'ignore' })
            progressListener?.({ requestId, phase: 'done' })
            return { evidence: [], evidenceState: { status: 'no_evidence' } }
          },
          async abort() { return true },
          onProgress(listener: (payload: { requestId: string; phase: string }) => void) {
            progressListener = listener
            return () => { unsubscribeCount += 1 }
          },
        },
      },
    },
  })

  try {
    const result = await runGroundedRetrieval({
      question: 'What evidence is available?',
      history: [{ role: 'user', content: 'Earlier question' }],
      onProgress: (event) => progress.push(event),
    })

    assert.deepEqual(result, { evidence: [], evidenceState: { status: 'no_evidence' } })
    assert.equal(capturedRequest().question, 'What evidence is available?')
    assert.equal(capturedRequest().policy, 'adaptive-grounded')
    assert.equal(progress.length, 1)
    assert.equal(unsubscribeCount, 1)
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
