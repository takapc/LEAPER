import test from 'node:test'
import assert from 'node:assert/strict'
import { customDataset, importDeck, parseDeck, readActiveDeck, readDecks, saveActiveDeck } from '../src/utils/customDeck.js'
import { searchWords } from '../src/utils/quizLogic.js'
import { readBrowserData } from '../src/utils/browserData.js'

const cards = [{ question: '憲法第9条', answer: '戦争放棄' }]
test('custom questions support Japanese and number searches and reject invalid imports', () => {
  const deck = parseDeck(cards, '公共.json')
  assert.equal(deck.name, '公共')
  const { words, language } = customDataset(deck)
  assert.equal(searchWords(words, '第9', language)[0].meanings[0].meaning, '戦争放棄')
  for (const data of [null, [], [{}], [{ word: 'x', meaning: ' ' }], [...cards, { ...cards[0], id: 1 }]]) {
    assert.throws(() => parseDeck(data, 'test.json'))
  }
})

test('saved modes isolate identical IDs, survive reload and never enter browser sync', (t) => {
  const entries = new Map()
  const storage = { getItem: k => entries.get(k) ?? null, setItem: (k, v) => entries.set(k, v), removeItem: k => entries.delete(k) }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  const before = readBrowserData(storage)
  const [a] = importDeck(JSON.stringify(cards), 'A.json')
  const [, b] = importDeck(JSON.stringify({ name: 'B', cards: [{ word: '1+1', meaning: '2' }] }), 'test.json')
  saveActiveDeck(a)
  const progress = customDataset(a).services
  progress.saveCheckedWordIdsToCookie([1])
  progress.saveUsedWordIdsToLocalStorage([1])
  progress.saveTotalQuizCountToLocalStorage(10)
  const other = customDataset(b).services
  assert.deepEqual(other.getCheckedWordIdsFromCookie(), [])
  assert.deepEqual(other.getUsedWordIdsFromLocalStorage(), [])
  assert.equal(other.getTotalQuizCountFromLocalStorage(), 0)
  assert.notEqual(other.FILTER_PREFERENCES_KEY, progress.FILTER_PREFERENCES_KEY)
  assert.deepEqual(readBrowserData(storage), before)
  assert.throws(() => importDeck(JSON.stringify(cards), 'A.json'))
  storage.setItem = () => { throw new Error('full') }
  assert.throws(() => importDeck(JSON.stringify(cards), 'C.json'))
  assert.deepEqual(readDecks(), [a, b])
  assert.deepEqual(customDataset(readActiveDeck(readDecks())).services.getCheckedWordIdsFromCookie(), [1])
  saveActiveDeck(null)
  assert.equal(readActiveDeck(readDecks()), undefined)
})
