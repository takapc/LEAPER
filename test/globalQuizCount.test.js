import test from 'node:test'
import assert from 'node:assert/strict'
import { createGlobalQuizCountHandler } from '../api/global-quiz-count.js'
import {
  getPendingGlobalQuizCount,
  getGlobalQuizSnapshot,
  startGlobalQuizSync,
  queueGlobalQuizIncrement,
  queueInitialGlobalQuizCount,
  syncGlobalQuizCount,
} from '../src/utils/globalQuizCount.js'

function installLocalStorage() {
  const values = new Map()
  global.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
  return values
}

test('queues the existing local total once and keeps new increments pending', async () => {
  const values = installLocalStorage()
  queueInitialGlobalQuizCount(12)
  queueInitialGlobalQuizCount(12)
  queueGlobalQuizIncrement()
  assert.equal(getPendingGlobalQuizCount(), 13)

  const calls = []
  const count = await syncGlobalQuizCount(async (_url, options) => {
    calls.push(JSON.parse(options.body))
    return { ok: true, json: async () => ({ count: 113 }) }
  })

  assert.equal(count, 113)
  assert.equal(calls[0].increment, 13)
  assert.equal(getPendingGlobalQuizCount(), 0)
  assert.equal(values.get('leapGlobalQuizCountMigrated'), 'true')
  delete global.localStorage
})

test('keeps a failed batch for an idempotent retry', async () => {
  installLocalStorage()
  queueGlobalQuizIncrement()
  let firstBatch
  await assert.rejects(syncGlobalQuizCount(async (_url, options) => {
    firstBatch = JSON.parse(options.body)
    return { ok: false, status: 503 }
  }))

  let retriedBatch
  await syncGlobalQuizCount(async (_url, options) => {
    retriedBatch = JSON.parse(options.body)
    return { ok: true, json: async () => ({ count: 1 }) }
  })
  assert.deepEqual(retriedBatch, firstBatch)
  delete global.localStorage
})

test('API validates batches and returns the atomically updated count', async () => {
  const evalCalls = []
  const redis = {
    get: async () => null,
    createScript: () => ({
      eval: async (keys, args) => {
        evalCalls.push({ keys, args })
        return 42
      },
    }),
  }
  const handler = createGlobalQuizCountHandler(redis)
  const makeResponse = () => ({
    headers: {},
    setHeader(key, value) { this.headers[key] = value },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  })

  const invalidResponse = makeResponse()
  await handler({ method: 'POST', body: { batchId: 'short', increment: 1 } }, invalidResponse)
  assert.equal(invalidResponse.statusCode, 400)

  const response = makeResponse()
  await handler({ method: 'POST', body: { batchId: '1234567890abcdef', increment: 3 } }, response)
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.body, { count: 42 })
  assert.equal(evalCalls[0].args[0], '3')
})

const settle = () => new Promise((resolve) => setImmediate(resolve))
const ok = (count) => ({ ok: true, json: async () => ({ count }) })

function setupSchedule(t, fetchImpl) {
  const storage = installLocalStorage()
  const win = new EventTarget()
  const doc = new EventTarget()
  let tick
  win.setInterval = (fn, ms) => {
    assert.equal(ms, 300000)
    tick = fn
    return 123
  }
  win.clearInterval = (id) => {
    assert.equal(id, 123)
    tick = null
  }
  const start = () => startGlobalQuizSync({ win, doc, fetchImpl })
  let stop = start()
  t.after(() => { stop(); delete global.localStorage })
  return {
    storage, win, doc, tick: () => tick(),
    restart() { stop(); stop = start() },
  }
}

test('five-minute timer batches draws, updates immediately and skips idle ticks', async (t) => {
  const calls = []
  let finish
  const { tick, storage } = setupSchedule(t, async (_, options) => {
    calls.push(options)
    if (!options) return ok(100)
    return new Promise(resolve => { finish = resolve })
  })
  await settle()
  await tick()
  for (let i = 0; i < 20; i++) queueGlobalQuizIncrement()
  assert.deepEqual(calls, [undefined])
  assert.equal(JSON.parse(storage.get('leapGlobalQuizCountQueue')).pending, 20)
  assert.equal(getGlobalQuizSnapshot().count, 120)
  const sending = tick()
  assert.equal(JSON.parse(calls[1].body).increment, 20)
  queueGlobalQuizIncrement()
  assert.equal(getGlobalQuizSnapshot().count, 121)
  finish(ok(125))
  await sending
  assert.equal(getGlobalQuizSnapshot().count, 126)
  assert.equal(getPendingGlobalQuizCount(), 1)
  assert.equal(calls.length, 2)
})

test('background and pagehide share one keepalive batch; restart retries the same ID before newer draws', async (t) => {
  const posts = []
  const { doc, win, restart, storage } = setupSchedule(t, async (_, options) => {
    if (!options) return ok(50)
    assert.equal(options.keepalive, true)
    posts.push(JSON.parse(options.body))
    if (posts.length === 1) throw new Error('response lost')
    return ok(posts.length === 2 ? 51 : 52)
  })
  await settle()
  queueGlobalQuizIncrement()
  doc.visibilityState = 'visible'
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(posts.length, 0)
  doc.visibilityState = 'hidden'
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(posts.length, 1)
  win.dispatchEvent(new Event('pagehide'))
  await settle()
  assert.equal(posts.length, 1)
  assert.equal(JSON.parse(storage.get('leapGlobalQuizCountQueue')).inFlight.id, posts[0].batchId)
  queueGlobalQuizIncrement()
  assert.equal(getGlobalQuizSnapshot().count, 52)
  assert.equal(getGlobalQuizSnapshot().offline, true)
  restart()
  await settle()
  assert.equal(posts.length, 3)
  assert.deepEqual(posts[0], posts[1])
  assert.notEqual(posts[1].batchId, posts[2].batchId)
  assert.deepEqual(getGlobalQuizSnapshot(), { count: 52, offline: false })
  win.dispatchEvent(new Event('pagehide'))
  await settle()
  assert.equal(posts.length, 3)
})

test('pagehide during startup flushes new draws after the count arrives', async (t) => {
  let respond
  const posts = []
  const { win } = setupSchedule(t, async (_, options) => {
    if (!options) return new Promise(resolve => { respond = resolve })
    posts.push(JSON.parse(options.body))
    return ok(51)
  })
  queueGlobalQuizIncrement()
  win.dispatchEvent(new Event('pagehide'))
  respond(ok(50))
  await settle()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].increment, 1)
  assert.equal(getGlobalQuizSnapshot().count, 51)
})

test('reconnecting sends only unsynced draws and splits batches at the API limit', async (t) => {
  const calls = []
  const { win, tick } = setupSchedule(t, async (_, options) => {
    if (!options) return { ok: false, status: 503 }
    calls.push(JSON.parse(options.body).increment)
    return ok(calls.reduce((sum, n) => sum + n, 100))
  })
  await settle()
  queueInitialGlobalQuizCount(5000)
  queueGlobalQuizIncrement()
  assert.equal(getGlobalQuizSnapshot().unsynced, 5001)
  win.dispatchEvent(new Event('online'))
  await settle()
  await tick()
  assert.deepEqual(calls, [5000, 1])
  assert.equal(getGlobalQuizSnapshot().count, 5101)
  assert.equal(getPendingGlobalQuizCount(), 0)
})
