import assert from 'node:assert/strict'
import test from 'node:test'
import { createShogiHandler } from '../api/shogi.js'
import { initialShogi, playShogi, shogiMoveChoices } from '../src/utils/shogi.js'

function position(pieces) {
  const game = initialShogi()
  game.board.fill(null)
  for (const [square, piece] of Object.entries(pieces)) game.board[square] = piece
  return game
}

test('moves respect blocking, self-check and promotion rules', () => {
  assert.deepEqual(shogiMoveChoices(initialShogi(), { from: 70, to: 43 }), [])
  const game = position({ 4: '1K', 18: '0P', 40: '0G', 13: '1R', 76: '0K' })
  assert.deepEqual(shogiMoveChoices(game, { from: 40, to: 39 }), [])
  assert.deepEqual(shogiMoveChoices(game, { from: 18, to: 9 }), [false, true])
  assert.deepEqual(shogiMoveChoices(position({ 4: '1K', 9: '0P', 76: '0K' }), { from: 9, to: 0 }), [true])
  const capture = position({ 4: '1K', 19: '0P', 10: '1+S', 76: '0K' })
  const next = playShogi(capture, { from: 19, to: 10, promote: true })
  assert.equal(next.board[10], '0+P')
  assert.equal(next.hands[0].S, 1)
  assert.equal(capture.board[10], '1+S')
})

test('drops reject double pawn, dead ranks and pawn-drop mate', () => {
  const game = position({ 4: '1K', 3: '1L', 5: '1L', 12: '1P', 14: '1P', 22: '0G', 54: '0P', 76: '0K' })
  game.hands[0].P = 1
  assert.deepEqual(shogiMoveChoices(game, { to: 45, drop: 'P' }), [])
  assert.deepEqual(shogiMoveChoices(game, { to: 2, drop: 'P' }), [])
  assert.deepEqual(shogiMoveChoices(game, { to: 13, drop: 'P' }), [])
  game.board[3] = null
  assert.deepEqual(shogiMoveChoices(game, { to: 13, drop: 'P' }), [false])
})

test('four occurrences of a position draw the game', () => {
  let game = position({ 4: '1K', 76: '0K' })
  game.history = []
  for (let cycle = 0; cycle < 4; cycle += 1) {
    for (const [from, to] of [[76, 75], [4, 3], [75, 76], [3, 4]]) {
      if (game.result) break
      game = playShogi(game, { from, to, promote: false })
    }
  }
  assert.deepEqual(game.result, { reason: 'repetition', winner: null })
})

test('room admits two players and serializes moves; stale, illegal and unauthorized writes fail', async () => {
  const records = new Map()
  const handler = createShogiHandler({
    get: async (key) => records.get(key),
    set: async (key, value) => records.set(key, value),
    createScript: (script) => ({
      eval: async ([key], [expected, next]) => {
        if (script.includes('INCR')) return 1
        if (records.get(key) !== expected) return 0
        records.set(key, next)
        return 1
      },
    }),
  })
  async function send(action, seat, fields = {}) {
    return handler({ method: 'POST', headers: {}, body: { action, token: seat.repeat(64), ...fields } }, {
      setHeader() {},
      status(status) { return { json: (body) => ({ status, body }) } },
    })
  }
  const { body: { code } } = await send('create', 'a')
  assert.equal((await send('read', 'c', { code })).status, 403)
  const join = await Promise.all([send('join', 'b', { code }), send('join', 'c', { code })])
  assert.deepEqual(join.map((entry) => entry.status), [200, 409])
  assert.equal((await send('join', 'b', { code })).body.side, 1)
  const turn = { code, ply: 0, move: { from: 54, to: 45, promote: false } }
  assert.equal((await send('move', 'b', turn)).status, 409)
  assert.equal((await send('move', 'a', { ...turn, move: { ...turn.move, to: 36 } })).status, 422)
  const moves = await Promise.all([send('move', 'a', turn), send('move', 'a', turn)])
  assert.deepEqual(moves.map((entry) => entry.status), [200, 409])
  const view = (await send('read', 'b', { code })).body
  assert.equal(view.game.board[45], '0P')
  assert.equal(view.game.history, undefined)
  assert.equal(view.players, undefined)
  assert.deepEqual((await send('resign', 'b', { code, ply: 1 })).body.game.result, { reason: 'resign', winner: 0 })
  const waiting = (await send('create', 'a')).body.code
  assert.equal((await send('cancel', 'a', { code: waiting })).status, 200)
  assert.equal((await send('join', 'b', { code: waiting })).status, 404)
})
