import { createLocalDatasetStore } from './localDatasetStore.js'
import { validateKikutanFilters } from './kikutanData.js'

const libraryKey = 'leaper:custom:decks'
const activeKey = 'leaper:custom:active'
const clean = (s) => typeof s === 'string' ? s.trim() : ''

export function parseDeck(input, filename) {
  const cards = Array.isArray(input) ? input : input?.cards
  const name = clean(input?.name) || clean(filename).replace(/\.json$/i, '')
  if (!name || !Array.isArray(cards) || !cards.length) throw new Error('教材名と1件以上のカードが必要です。')
  const ids = new Set()
  const words = cards.map((card, index) => {
    const id = card?.id === undefined ? index + 1 : card.id
    const word = clean(card?.word ?? card?.question)
    const meaning = clean(card?.meaning ?? card?.answer)
    if (!word || !meaning) throw new Error(`${index + 1}件目の問題と答えを文字列で指定してください。`)
    if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) throw new Error(`${index + 1}件目のidは重複しない正の整数にしてください。`)
    ids.add(id)
    return { id, word, meaning }
  })
  return { name, words }
}

export function readDecks() {
  try {
    const library = JSON.parse(localStorage.getItem(libraryKey))
    if (!Array.isArray(library)) return []
    return library.map(({ name, words }) => parseDeck({ name, cards: words }))
  } catch { return [] }
}

export function importDeck(text, filename) {
  let data
  try { data = JSON.parse(text) } catch { throw new Error('JSONの書式を確認してください。') }
  const deck = parseDeck(data, filename)
  const decks = readDecks()
  if (decks.some(({ name }) => name === deck.name)) throw new Error('同名の教材があります。教材名を変更してください。')
  decks.push(deck)
  try { localStorage.setItem(libraryKey, JSON.stringify(decks)) }
  catch { throw new Error('保存できませんでした。ブラウザーの空き容量と設定を確認してください。') }
  return decks
}

export function readActiveDeck(decks) {
  try { return decks.find(({ name }) => name === localStorage.getItem(activeKey)) }
  catch { return undefined }
}

export function saveActiveDeck(deck) {
  try {
    if (deck) localStorage.setItem(activeKey, deck.name)
    else localStorage.removeItem(activeKey)
  } catch { /* Keep switching available in memory. */ }
}

export function customDataset(deck) {
  return {
    custom: true, title: deck.name,
    language: 'ja', partOfSpeechLabels: {},
    searchLabel: '問題を検索', searchExample: 'キーワードを入力',
    source: 'カスタムモード（このブラウザーに保存）',
    services: createLocalDatasetStore(`leaper:custom:progress:${deck.name}:`, () => localStorage, (value) => {
      const filters = validateKikutanFilters(value)
      if (filters.selectedParts.length || filters.selectedTags.length || filters.hint) throw new Error('Invalid custom filters')
      return filters
    }),
    words: deck.words.map(({ id, word, meaning }) => ({
      id, word, meanings: [{ partOfSpeech: '', meaning }], relatedWords: [],
    })),
  }
}
