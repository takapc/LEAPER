import { createHash, randomBytes } from 'node:crypto'
import { Redis } from '@upstash/redis'
import { initialShogi, playShogi } from '../src/utils/shogi.js'

const ttl = 24 * 60 * 60
const hash = (value) => createHash('sha256').update(value).digest('hex')
const swap = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  return 1
`
const limit = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
  return count
`

export function createShogiHandler(redis) {
  const save = redis.createScript(swap)
  const rate = redis.createScript(limit)
  return async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    const send = (status, data) => response.status(status).json(data)
    const fail = (status, error) => send(status, { error })
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST')
      return fail(405, 'POSTで送信してください。')
    }
    const { action, code, token, ply, move } = request.body || {}
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token || '') || !['create', 'join', 'read', 'move', 'resign', 'cancel'].includes(action)) {
      return fail(400, '対局リクエストが正しくありません。')
    }
    try {
      const seat = hash(token)
      const show = (room, roomCode) => {
        const { history, ...game } = room.game
        return send(200, { code: roomCode, side: room.players.indexOf(seat), ready: room.players.length === 2, game })
      }
      if (action === 'create' || action === 'join') {
        const ip = request.headers['x-vercel-forwarded-for'] || request.socket?.remoteAddress || 'unknown'
        const count = await rate.eval([`leaper:shogi:limit:${hash(String(ip))}`], [])
        if (Number(count) > 30) return fail(429, '操作が続いています。少し待ってからお試しください。')
      }
      if (action === 'create') {
        const newCode = randomBytes(6).toString('hex')
        const room = { players: [seat], game: initialShogi() }
        const created = await redis.set(`leaper:shogi:${newCode}`, JSON.stringify(room), { nx: true, ex: ttl })
        if (!created) return fail(409, 'もう一度部屋を作ってください。')
        return show(room, newCode)
      }
      if (typeof code !== 'string' || !/^[a-f0-9]{12}$/.test(code || '')) return fail(400, '招待コードを確認してください。')
      const key = `leaper:shogi:${code}`
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const stored = await redis.get(key)
        if (!stored) return fail(404, '部屋が見つかりません。招待コードか有効期限を確認してください。')
        const raw = typeof stored === 'string' ? stored : JSON.stringify(stored)
        const room = typeof stored === 'string' ? JSON.parse(stored) : stored
        const side = room.players.indexOf(seat)
        if (room.closed && !(action === 'cancel' && side === 0)) return fail(404, 'この部屋は閉じられました。')
        if (action === 'join') {
          if (side >= 0) return show(room, code)
          if (room.players.length === 2) return fail(409, 'この部屋にはすでに2人そろっています。')
          room.players.push(seat)
        } else {
          if (side < 0) return fail(403, 'この対局に参加していません。')
          if (action === 'read') return show(room, code)
          const { game } = room
          if (action === 'cancel') {
            if (room.players.length === 2) return fail(409, '相手が参加したため、対局が始まりました。')
            if (room.closed) return show(room, code)
            room.closed = true
          } else if (room.players.length !== 2 || game.result || game.ply !== ply) {
            return fail(409, '対局が更新されました。盤面を確認してください。')
          } else if (action === 'resign') {
            game.result = { reason: 'resign', winner: 1 - side }
          } else {
            if (game.turn !== side) return fail(409, '相手の手番です。')
            const next = move && playShogi(game, move)
            if (!next) return fail(422, 'その手は指せません。')
            room.game = next
          }
        }
        if (Number(await save.eval([key], [raw, JSON.stringify(room), ttl])) === 1) return show(room, code)
      }
      return fail(409, '対局が更新されました。盤面を確認してください。')
    } catch {
      return fail(503, '対局サーバーに接続できません。時間をおいてお試しください。')
    }
  }
}

let handler
export default async function shogi(request, response) {
  try {
    handler ??= createShogiHandler(Redis.fromEnv({ automaticDeserialization: false }))
    return await handler(request, response)
  } catch {
    response.setHeader('Cache-Control', 'no-store')
    return response.status(503).json({ error: '対局サーバーを利用できません。' })
  }
}
