const QUEUE_KEY = 'leapGlobalQuizCountQueue'
const MIGRATED_KEY = 'leapGlobalQuizCountMigrated'
const MAX_BATCH_INCREMENT = 5000

let syncInProgress = null
let snapshot = { count: null, offline: false }
const subscribers = new Set()

export function subscribeGlobalQuizCount(listener) {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}

export function getGlobalQuizSnapshot() {
  return snapshot
}

function publish(next) {
  snapshot = next
  for (const listener of subscribers) listener()
}

function addToDisplay(increment) {
  const count = snapshot.count === null ? null : snapshot.count + increment
  if (snapshot.offline) publish({ count, offline: true, unsynced: unconfirmedCount() })
  else if (count !== null) publish({ count, offline: false })
}

function unconfirmedCount() {
  const { pending, inFlight } = readQueue()
  return pending + (inFlight?.increment ?? 0)
}

function emptyQueue() {
  return { pending: 0, inFlight: null, migrationQueued: false }
}

function readQueue() {
  try {
    const value = JSON.parse(localStorage.getItem(QUEUE_KEY))
    if (!value || !Number.isSafeInteger(value.pending) || value.pending < 0) return emptyQueue()
    return {
      pending: value.pending,
      inFlight: value.inFlight ?? null,
      migrationQueued: Boolean(value.migrationQueued),
    }
  } catch {
    return emptyQueue()
  }
}

function writeQueue(queue) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue))
    return true
  } catch (error) {
    console.error('共有累計語数キューの保存に失敗しました:', error)
  }
}

function isMigrated() {
  try {
    return localStorage.getItem(MIGRATED_KEY) === 'true'
  } catch {
    return false
  }
}

function markMigrated() {
  try {
    localStorage.setItem(MIGRATED_KEY, 'true')
  } catch (error) {
    console.error('共有累計語数の移行状態を保存できませんでした:', error)
  }
}

function createBatchId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replaceAll('-', '')
  return `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`
}

export function queueInitialGlobalQuizCount(count) {
  if (isMigrated()) return
  const queue = readQueue()
  if (queue.migrationQueued || queue.inFlight?.includesMigration) return

  const safeCount = Number.isSafeInteger(count) && count > 0 ? count : 0
  if (safeCount === 0) {
    markMigrated()
    return
  }

  queue.pending += safeCount
  queue.migrationQueued = true
  writeQueue(queue)
  addToDisplay(safeCount)
}

export function queueGlobalQuizIncrement() {
  const queue = readQueue()
  queue.pending += 1
  writeQueue(queue)
  addToDisplay(1)
}

export function getPendingGlobalQuizCount() {
  return readQueue().pending
}

function prepareBatch() {
  const queue = readQueue()
  if (queue.inFlight) return queue.inFlight
  if (queue.pending === 0) return null

  const increment = Math.min(queue.pending, MAX_BATCH_INCREMENT)
  const batch = {
    id: createBatchId(),
    increment,
    includesMigration: queue.migrationQueued,
  }
  queue.pending -= increment
  queue.inFlight = batch
  if (batch.includesMigration) queue.migrationQueued = false
  // Never send a new batch unless its retry ID is durable.
  if (!writeQueue(queue)) throw new Error('共有累計の送信情報を保存できませんでした')
  return batch
}

function completeBatch(batch) {
  const queue = readQueue()
  if (queue.inFlight?.id !== batch.id) return
  queue.inFlight = null
  writeQueue(queue)
  if (batch.includesMigration) markMigrated()
}

async function requestGlobalQuizCount(fetchImpl) {
  const batch = prepareBatch()
  const response = await fetchImpl('/api/global-quiz-count', batch ? {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ batchId: batch.id, increment: batch.increment }),
  } : undefined)

  if (!response.ok) throw new Error(`Global count request failed: ${response.status}`)
  const data = await response.json()
  if (!Number.isSafeInteger(data.count) || data.count < 0) {
    throw new Error('Global count response was invalid')
  }
  if (batch) completeBatch(batch)
  publish({ count: data.count + getPendingGlobalQuizCount(), offline: false })
  return data.count
}

export function syncGlobalQuizCount(fetchImpl = fetch) {
  if (!syncInProgress) {
    syncInProgress = requestGlobalQuizCount(fetchImpl).catch((error) => {
      publish({ ...snapshot, offline: true, unsynced: unconfirmedCount() })
      throw error
    }).finally(() => {
      syncInProgress = null
    })
  }
  return syncInProgress
}

const SYNC_INTERVAL_MS = 5 * 60 * 1000

export function startGlobalQuizSync({ win = window, doc = document, fetchImpl = fetch } = {}) {
  let running = false
  let flushAgain = false
  let stopped = false

  async function flush(initial = false) {
    const { pending, inFlight } = readQueue()
    if (!initial && !pending && !inFlight) return
    if (running) {
      if (pending) flushAgain = true
      return
    }
    running = true
    try {
      // Bound the work to the backlog at this trigger, including any unconfirmed batch.
      const requests = Math.ceil(pending / MAX_BATCH_INCREMENT) + (inFlight ? 1 : 0)
      for (let i = 0; i < Math.max(1, requests) && !stopped; i++) {
        if (i && !getPendingGlobalQuizCount()) break
        await syncGlobalQuizCount(fetchImpl)
      }
      if (flushAgain && !stopped && getPendingGlobalQuizCount()) await syncGlobalQuizCount(fetchImpl)
    } catch {
      // Retry on the next trigger with the same persisted batch ID.
    } finally {
      running = false
      flushAgain = false
    }
  }

  const send = () => flush()
  const onOnline = () => flush(snapshot.offline)
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') send()
  }
  const timer = win.setInterval(send, SYNC_INTERVAL_MS)
  win.addEventListener('online', onOnline)
  win.addEventListener('pagehide', send)
  doc.addEventListener('visibilitychange', onVisibility)
  flush(true)
  return () => {
    stopped = true
    win.clearInterval(timer)
    win.removeEventListener('online', onOnline)
    win.removeEventListener('pagehide', send)
    doc.removeEventListener('visibilitychange', onVisibility)
  }
}
