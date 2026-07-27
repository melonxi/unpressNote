import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MAX_TRACKED_SESSIONS,
  type TurnExpansionMap,
  isTurnExpanded,
  parseExpansion,
  pruneExpansion,
  toggleTurn,
} from './turnExpansion'

test('默认折叠：空表里任何活动区都不是展开态', () => {
  assert.equal(isTurnExpanded({}, 'chat-1', 'turn-0'), false)
})

test('toggle 展开后可读回，再次 toggle 收起', () => {
  const opened = toggleTurn({}, 'chat-1', 'turn-0', 1000)
  assert.equal(isTurnExpanded(opened, 'chat-1', 'turn-0'), true)

  const closed = toggleTurn(opened, 'chat-1', 'turn-0', 2000)
  assert.equal(isTurnExpanded(closed, 'chat-1', 'turn-0'), false)
})

test('同一会话可同时展开多个活动区', () => {
  let map = toggleTurn({}, 'chat-1', 'turn-0', 1000)
  map = toggleTurn(map, 'chat-1', 'turn-2', 1100)
  assert.deepEqual(map['chat-1'].turns, ['turn-0', 'turn-2'])
  assert.equal(map['chat-1'].lastAccessed, 1100)
})

test('会话内全部收起后整条删除，不留空壳占 LRU 名额', () => {
  let map = toggleTurn({}, 'chat-1', 'turn-0', 1000)
  map = toggleTurn(map, 'chat-1', 'turn-0', 1200)
  assert.equal('chat-1' in map, false)
})

test('超出上限时丢掉最旧的会话', () => {
  const map: TurnExpansionMap = {}
  for (let index = 0; index < 5; index += 1) {
    map[`chat-${index}`] = { turns: ['turn-0'], lastAccessed: index }
  }
  const pruned = pruneExpansion(map, 3)
  assert.deepEqual(Object.keys(pruned).sort(), ['chat-2', 'chat-3', 'chat-4'])
})

test('未超上限时原样返回', () => {
  const map: TurnExpansionMap = { a: { turns: ['t'], lastAccessed: 1 } }
  assert.equal(pruneExpansion(map, MAX_TRACKED_SESSIONS), map)
})

test('toggle 时顺带裁剪，存储不会无限增长', () => {
  const map: TurnExpansionMap = {}
  for (let index = 0; index < MAX_TRACKED_SESSIONS; index += 1) {
    map[`chat-${index}`] = { turns: ['turn-0'], lastAccessed: index }
  }
  const next = toggleTurn(map, 'chat-new', 'turn-0', 9999)
  assert.equal(Object.keys(next).length, MAX_TRACKED_SESSIONS)
  assert.equal('chat-0' in next, false, '最旧的会话应被丢弃')
  assert.equal(isTurnExpanded(next, 'chat-new', 'turn-0'), true)
})

test('parseExpansion 容错：非法内容一律回落空表', () => {
  assert.deepEqual(parseExpansion(null), {})
  assert.deepEqual(parseExpansion('not json'), {})
  assert.deepEqual(parseExpansion('[]'), {})
  assert.deepEqual(parseExpansion('{"chat-1": 42}'), {})
  assert.deepEqual(parseExpansion('{"chat-1": {"turns": "x"}}'), {})
})

test('parseExpansion 丢弃非字符串的 id，并补齐缺失的 lastAccessed', () => {
  const parsed = parseExpansion('{"chat-1": {"turns": ["a", 3, null, "b"]}}')
  assert.deepEqual(parsed['chat-1'].turns, ['a', 'b'])
  assert.equal(parsed['chat-1'].lastAccessed, 0)
})

test('parseExpansion 能读回 toggle 写出的结构', () => {
  const map = toggleTurn({}, 'chat-1', 'turn-0', 1000)
  assert.deepEqual(parseExpansion(JSON.stringify(map)), map)
})
