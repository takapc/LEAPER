import { useEffect, useRef, useState } from 'react'
import {
  Alert, Box, Button, FormControl, FormLabel, Grid, HStack, Image, Input, Modal, ModalBody,
  ModalCloseButton, ModalContent, ModalHeader, ModalOverlay, Stack, Text,
} from '@chakra-ui/react'
import { handPieces, inCheck, pieceNames, shogiMoveChoices } from '../utils/shogi.js'

const pieceImages = {
  K: 'king', R: 'rook', B: 'bishop', G: 'gold', S: 'silver', N: 'knight', L: 'lance', P: 'pawn',
  '+R': 'dragon', '+B': 'horse', '+S': 'promoted-silver', '+N': 'promoted-knight',
  '+L': 'promoted-lance', '+P': 'tokin',
}

function ShogiPiece({ kind, size, reversed }) {
  return <Image src={`${import.meta.env.BASE_URL}shogi/${pieceImages[kind]}.webp`}
    alt="" boxSize={size} flexShrink={0} objectFit="contain" draggable={false}
    transform={reversed ? 'rotate(180deg)' : undefined}
    fallback={<Box as="span">{pieceNames[kind]}</Box>} />
}

const sideNames = ['先手', '後手']
const squares = Array.from({ length: 81 }, (_, index) => index)
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('')

async function request(body, signal = AbortSignal.timeout(10000)) {
  const response = await fetch('/api/shogi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const error = new Error(data?.error || '対局サーバーに接続できません。')
    error.status = response.status
    throw error
  }
  return data
}

export default function ShogiDialog({ isOpen, onClose }) {
  const [token] = useState(newToken)
  const [room, setRoom] = useState(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [connectionError, setConnectionError] = useState('')
  const [selection, setSelection] = useState(null)
  const [promotion, setPromotion] = useState(null)
  const [confirmResign, setConfirmResign] = useState(false)
  const [copyMessage, setCopyMessage] = useState('')
  const closeRef = useRef()
  const roomCode = room?.code
  const game = room?.game

  useEffect(() => {
    if (!isOpen || !roomCode || game?.result || busy) return
    const controller = new AbortController()
    let timer
    async function poll() {
      try {
        const next = await request({ action: 'read', code: roomCode, token }, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]))
        if (!controller.signal.aborted) {
          setRoom(next)
          setConnectionError('')
        }
      } catch (failure) {
        if (controller.signal.aborted) return
        if (failure.status === 404) {
          setRoom(null)
          setError(failure.message)
          setSelection(null)
          setPromotion(null)
          setConfirmResign(false)
          setCopyMessage('')
          setConnectionError('')
          controller.abort()
        } else {
          setConnectionError('対局を同期できません。再接続中です。')
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 2000)
      }
    }
    poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [isOpen, roomCode, game?.result, busy, token])

  async function perform(action, fields = {}) {
    setBusy(true)
    setError('')
    try {
      const next = await request({ action, token, code: roomCode, ply: game?.ply, ...fields })
      if (action === 'cancel') resetRoom()
      else setRoom(next)
      setConnectionError('')
    } catch (failure) {
      setError(failure.name === 'Error' ? failure.message : '通信に失敗しました。時間をおいてお試しください。')
    } finally {
      setBusy(false)
    }
  }

  function resetRoom() {
    setRoom(null)
    setCode('')
    setSelection(null)
    setConfirmResign(false)
    setCopyMessage('')
    setError('')
    setConnectionError('')
  }

  function sendMove(move, promote) {
    setSelection(null)
    setPromotion(null)
    perform('move', { move: { ...move, promote } })
  }

  const canMove = room?.ready && !game.result && room.side === game.turn && !busy && !promotion && !confirmResign
  const destinations = canMove && selection
    ? new Map(squares.map((to) => [to, shogiMoveChoices(game, { ...selection, to })]).filter(([, choices]) => choices.length))
    : new Map()
  function selectSquare(square) {
    const choices = destinations.get(square)
    if (choices) {
      const move = { ...selection, to: square }
      if (choices.length === 2) setPromotion(move)
      else sendMove(move, choices[0])
    } else {
      setSelection(selection?.from === square ? null : { from: square })
    }
  }

  function hand(side) {
    const pieces = handPieces.filter((kind) => game.hands[side][kind])
    return (
      <HStack wrap="wrap" minH="36px">
        <Text fontSize="sm">{sideNames[side]}の持駒</Text>
        {pieces.length ? pieces.map((kind) => (
          <Button key={kind} size="sm" minH="36px" isDisabled={!canMove || side !== room.side}
            gap={1} px={2}
            aria-label={`${sideNames[side]}の持駒 ${pieceNames[kind]}${game.hands[side][kind]}枚`}
            aria-pressed={side === room.side && selection?.drop === kind}
            onClick={() => setSelection(selection?.drop === kind ? null : { drop: kind })}>
            <ShogiPiece kind={kind} size="28px" />
            {game.hands[side][kind]}
          </Button>
        )) : <Text fontSize="sm">なし</Text>}
      </HStack>
    )
  }

  const status = game?.result
    ? game.result.winner === null ? '千日手で引き分け'
      : `${{ mate: '詰み', resign: '投了', repetition: '連続王手の千日手' }[game.result.reason]}・${sideNames[game.result.winner]}の勝ち`
    : room?.ready ? `${sideNames[game.turn]}の手番（${game.turn === room.side ? 'あなた' : '相手'}）${inCheck(game.board, game.turn) ? '・王手' : ''}`
      : '相手の参加を待っています'

  return (
    <Modal isOpen={isOpen} onClose={onClose} initialFocusRef={closeRef} isCentered scrollBehavior="inside" size="lg">
      <ModalOverlay />
      <ModalContent mx={3} bg="white" color="gray.800">
        <ModalHeader>オンライン将棋</ModalHeader>
        <ModalCloseButton ref={closeRef} aria-label="将棋を閉じる" />
        <ModalBody px={{ base: 3, sm: 6 }} pb={5}>
          <Stack spacing={3}>
            {error && <Alert status="error">{error}</Alert>}
            {connectionError && <Alert status="warning">{connectionError}</Alert>}
            {!room ? <>
              <Button colorScheme="teal" isDisabled={busy} onClick={() => perform('create')}>招待コードを発行</Button>
              <Stack as="form" onSubmit={(event) => {
                event.preventDefault()
                if (!busy) perform('join', { code: code.trim().toLowerCase() })
              }}>
                <FormControl>
                  <FormLabel>招待コード</FormLabel>
                  <Input value={code} onChange={(event) => setCode(event.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={12} />
                </FormControl>
                <Button type="submit" isDisabled={busy || !/^[a-f\d]{12}$/i.test(code.trim())}>対局に参加</Button>
              </Stack>
            </> : <>
              <Text aria-live="polite" fontWeight="bold">{status}</Text>
              <Text fontSize="sm">あなたは{sideNames[room.side]}です</Text>
              {!room.ready && <>
                <HStack wrap="wrap">
                  <Text fontFamily="mono" userSelect="all">{room.code}</Text>
                  <Button size="sm" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(room.code)
                      setCopyMessage('コピーしました')
                    } catch {
                      setCopyMessage('コードを選択してコピーしてください')
                    }
                  }}>招待コードをコピー</Button>
                </HStack>
                <Text aria-live="polite" fontSize="sm">{copyMessage || '対局する相手にこのコードを共有してください。'}</Text>
              </>}
              {hand(1 - room.side)}
              <Grid templateColumns="repeat(9, minmax(0, 1fr))" borderTop="1px solid" borderLeft="1px solid" borderColor="orange.900" aria-label="将棋盤">
                {(room.side === 0 ? squares : [...squares].reverse()).map((square) => {
                  const piece = game.board[square]
                  const owned = piece?.[0] === String(room.side)
                  const selected = selection?.from === square
                  const destination = destinations.has(square)
                  const lastMove = game.lastMove?.to === square
                  const kind = piece?.slice(1)
                  const label = pieceNames[kind]
                  return (
                    <Button key={square} h="auto" aspectRatio="1" minW={0} p={0} borderRadius={0}
                      borderRight="1px solid" borderBottom="1px solid" borderColor="orange.900"
                      bg={selected ? 'orange.300' : lastMove ? 'yellow.200' : 'orange.100'}
                      _hover={{ bg: 'orange.200' }} _disabled={{ opacity: 1, cursor: 'default' }}
                      isDisabled={!canMove || (!owned && !destination)} onClick={() => selectSquare(square)}
                      aria-pressed={selected}
                      aria-label={`${9 - square % 9}筋${Math.floor(square / 9) + 1}段 ${piece ? sideNames[Number(piece[0])] + label : '空き'}${destination ? '・移動先' : ''}`}>
                      {piece
                        ? <ShogiPiece kind={kind} size="94%" reversed={!owned} />
                        : destination && <Box as="span" aria-hidden="true">・</Box>}
                    </Button>
                  )
                })}
              </Grid>
              {hand(room.side)}
              {promotion && <HStack wrap="wrap" aria-label="成りの選択">
                <Button autoFocus colorScheme="teal" onClick={() => sendMove(promotion, true)}>成る</Button>
                <Button onClick={() => sendMove(promotion, false)}>成らない</Button>
                <Button variant="ghost" onClick={() => setPromotion(null)}>キャンセル</Button>
              </HStack>}
              {confirmResign ? <HStack wrap="wrap">
                <Button autoFocus onClick={() => setConfirmResign(false)}>キャンセル</Button>
                <Button colorScheme="red" isDisabled={busy || game.result} onClick={() => {
                  setConfirmResign(false)
                  setSelection(null)
                  perform('resign')
                }}>投了を確定</Button>
              </HStack> : room.ready && !game.result ? (
                <Button variant="ghost" alignSelf="end" isDisabled={busy || !!promotion} onClick={() => setConfirmResign(true)}>投了</Button>
              ) : (
                <Button variant="outline" alignSelf="end" isDisabled={busy}
                  onClick={() => game.result ? resetRoom() : perform('cancel')}>
                  {game.result ? '対局メニューへ' : '待機をやめる'}
                </Button>
              )}
            </>}
          </Stack>
        </ModalBody>
      </ModalContent>
    </Modal>
  )
}
