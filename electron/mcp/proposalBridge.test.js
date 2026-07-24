const assert = require('node:assert/strict')
const test = require('node:test')

const { createProposalBridge } = require('./proposalBridge')

function fakeWindow() {
  const listeners = new Map()
  const sent = []
  return {
    sent,
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send(channel, payload) { sent.push({ channel, payload }) },
      once(event, handler) { listeners.set(event, handler) },
      removeListener(event, handler) {
        if (listeners.get(event) === handler) listeners.delete(event)
      },
      emit(event) { listeners.get(event)?.() },
    },
  }
}

test('enqueue resolves only after renderer persistence acknowledgement', async () => {
  const window = fakeWindow()
  const bridge = createProposalBridge({ getWindow: () => window, generateId: () => 'proposal-1' })
  const pending = bridge.enqueue({ title: 'Draft', content: 'Body' })
  assert.equal(window.sent[0].channel, 'mcp:proposal')
  assert.equal(window.sent[0].payload.proposalId, 'proposal-1')
  assert.equal(bridge.getPendingCount(), 1)
  assert.equal(bridge.acknowledge('proposal-1', { ok: true }), true)
  assert.deepEqual(await pending, { proposalId: 'proposal-1', persisted: true })
  assert.equal(bridge.getPendingCount(), 0)
})

test('enqueue fails closed on acknowledgement timeout', async () => {
  const window = fakeWindow()
  const bridge = createProposalBridge({
    getWindow: () => window,
    generateId: () => 'proposal-timeout',
    ackTimeoutMs: 5,
  })
  await assert.rejects(
    bridge.enqueue({ title: 'Draft', content: 'Body' }),
    /Timed out waiting for proposal persistence acknowledgement/,
  )
})

test('enqueue fails when the renderer window is unavailable or destroyed', async () => {
  const missing = createProposalBridge({ getWindow: () => null })
  await assert.rejects(missing.enqueue({}), /window is not ready/)

  const window = fakeWindow()
  const bridge = createProposalBridge({ getWindow: () => window, generateId: () => 'proposal-closed' })
  const pending = bridge.enqueue({ title: 'Draft', content: 'Body' })
  window.webContents.emit('destroyed')
  await assert.rejects(pending, /window closed before proposal persistence/)
})

test('duplicate or late acknowledgements do not resolve another proposal', async () => {
  const window = fakeWindow()
  let sequence = 0
  const bridge = createProposalBridge({
    getWindow: () => window,
    generateId: () => (sequence++ === 0 ? 'same-id' : 'new-id'),
  })
  const first = bridge.enqueue({ title: 'One', content: 'One' })
  bridge.acknowledge('same-id', { ok: true })
  await first
  assert.equal(bridge.acknowledge('same-id', { ok: true }), false)
  const second = bridge.enqueue({ title: 'Two', content: 'Two' })
  assert.equal(window.sent[1].payload.proposalId, 'new-id')
  bridge.acknowledge('new-id', { ok: true })
  await second
})
