export const pieceNames = { K: '玉', R: '飛', B: '角', G: '金', S: '銀', N: '桂', L: '香', P: '歩', '+R': '龍', '+B': '馬', '+S': '成銀', '+N': '成桂', '+L': '成香', '+P': 'と' }
export const handPieces = ['R', 'B', 'G', 'S', 'N', 'L', 'P']
const emptyHand = () => Object.fromEntries(handPieces.map((kind) => [kind, 0]))
const backRank = 'LNSGKGSNL'
const player = (piece) => Number(piece?.[0] ?? -1)
const kindOf = (piece) => piece.slice(1)
const row = (square) => Math.floor(square / 9)
const col = (square) => square % 9
const validSquare = (square) => Number.isInteger(square) && square >= 0 && square < 81
const distanceFromEnd = (square, side) => side === 0 ? row(square) : 8 - row(square)
const deadEnd = (kind, square, side) => distanceFromEnd(square, side) < ({ P: 1, L: 1, N: 2 }[kind] || 0)
const positionKey = ({ board, hands, turn }) => JSON.stringify([board, hands, turn])

export function initialShogi() {
  const board = Array(81).fill(null)
  for (let file = 0; file < 9; file += 1) {
    board[file] = '1' + backRank[file]
    board[18 + file] = '1P'
    board[54 + file] = '0P'
    board[72 + file] = '0' + backRank[file]
  }
  board[10] = '1R'
  board[16] = '1B'
  board[64] = '0B'
  board[70] = '0R'
  const game = { board, hands: [emptyHand(), emptyHand()], turn: 0, ply: 0, result: null, lastMove: null }
  return { ...game, history: [{ position: positionKey(game), check: false }] }
}

function reaches(board, from, to) {
  if (from === to) return false
  const piece = board[from]
  const side = player(piece)
  const kind = kindOf(piece)
  const dx = col(to) - col(from)
  const dy = row(to) - row(from)
  const forward = side === 0 ? -dy : dy
  const x = Math.abs(dx)
  const y = Math.abs(dy)
  const adjacent = Math.max(x, y) === 1
  if (kind === 'K') return adjacent
  if (kind === 'G' || ['+P', '+L', '+N', '+S'].includes(kind)) {
    return adjacent && (forward === 1 || forward === 0 || x === 0)
  }
  if (kind === 'S') return adjacent && (forward === 1 || (forward === -1 && x === 1))
  if (kind === 'N') return forward === 2 && x === 1
  if (kind === 'P') return forward === 1 && x === 0
  if ((kind === '+R' || kind === '+B') && adjacent) return true
  const slides = kind === 'L' ? x === 0 && forward > 0
    : kind.endsWith('R') ? x === 0 || y === 0 : x === y
  if (!slides) return false
  const step = Math.sign(dx) + 9 * Math.sign(dy)
  for (let square = from + step; square !== to; square += step) {
    if (board[square]) return false
  }
  return true
}

export function inCheck(board, side) {
  const king = board.indexOf(side + 'K')
  return king >= 0 && board.some((piece, from) => player(piece) === 1 - side && reaches(board, from, king))
}

// Return the available promotion choices for a move that leaves the king safe.
export function shogiMoveChoices(game, { from, to, drop }) {
  const { board, hands, turn, result } = game
  if (result || !validSquare(to)) return []
  const target = board[to]
  if (player(target) === turn || (target && kindOf(target) === 'K')) return []
  const next = board.slice()
  if (drop !== undefined) {
    if (!handPieces.includes(drop) || target || !hands[turn][drop] || deadEnd(drop, to, turn)) return []
    if (drop === 'P' && board.some((piece, square) => piece === turn + 'P' && col(square) === col(to))) return []
    next[to] = turn + drop
    if (inCheck(next, turn)) return []
    // An adjacent pawn check cannot be blocked by a drop.
    if (drop === 'P' && next[to + (turn === 0 ? -9 : 9)] === (1 - turn) + 'K'
      && !hasBoardMove({ ...game, board: next, turn: 1 - turn })) return []
    return [false]
  }
  if (!validSquare(from) || player(board[from]) !== turn || !reaches(board, from, to)) return []
  const kind = kindOf(board[from])
  next[to] = next[from]
  next[from] = null
  if (inCheck(next, turn)) return []
  if (deadEnd(kind, to, turn)) return [true]
  return ['P', 'L', 'N', 'S', 'B', 'R'].includes(kind)
    && (distanceFromEnd(from, turn) < 3 || distanceFromEnd(to, turn) < 3) ? [false, true] : [false]
}

function hasBoardMove(game) {
  return game.board.some((piece, from) => player(piece) === game.turn
    && game.board.some((_, to) => shogiMoveChoices(game, { from, to }).length))
}

export function playShogi(game, move) {
  const { from, to, drop, promote } = move
  if (!shogiMoveChoices(game, move).includes(promote)) return null
  const { turn } = game
  const board = game.board.slice()
  const hands = game.hands.map((hand) => ({ ...hand }))
  if (board[to]) hands[turn][kindOf(board[to]).replace('+', '')] += 1
  if (drop !== undefined) {
    board[to] = turn + drop
    hands[turn][drop] -= 1
  } else {
    board[to] = turn + (promote ? '+' : '') + kindOf(board[from])
    board[from] = null
  }
  const next = { ...game, board, hands, turn: 1 - turn, ply: game.ply + 1, lastMove: { from: from ?? null, to } }
  const check = inCheck(board, next.turn)
  const position = positionKey(next)
  next.history = [...game.history, { position, check }]
  const occurrences = next.history.flatMap((entry, index) => entry.position === position ? [index] : [])
  if (!hasBoardMove(next) && !handPieces.some((piece) => hands[next.turn][piece]
    && board.some((_, to) => shogiMoveChoices(next, { to, drop: piece }).length))) {
    next.result = { reason: 'mate', winner: turn }
  } else if (occurrences.length >= 4) {
    const first = occurrences.at(-4)
    const checkingSide = [0, 1].find((side) =>
      next.history.slice(first + 1).every((entry, index) => (first + index) % 2 !== side || entry.check))
    next.result = { reason: 'repetition', winner: checkingSide === undefined ? null : 1 - checkingSide }
  }
  return next
}
