import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createIdiomStore } from '../src/utils/idiomData.js'
import { defaultFilters, readBrowserData, validateBrowserData } from '../src/utils/browserData.js'
import { searchEnglishWords } from '../src/utils/quizLogic.js'

const words = JSON.parse(readFileSync(new URL('../src/data/idioms.json', import.meta.url), 'utf8'))

test('499 idiom cards cover each of the 502 source entries exactly once', () => {
  assert.equal(words.length, 499)
  assert.equal(new Set(words.map(({ word }) => word)).size, words.length)
  assert.deepEqual(words.flatMap(({ refs }) => refs).sort((a, b) => a - b),
    Array.from({ length: 502 }, (_, index) => 743 + index))
  words.forEach(({ id, word, refs, meanings, relatedWords }, index) => {
    assert.equal(id, index + 1)
    assert.ok(word.trim() && refs.length && meanings.length >= refs.length, String(id))
    for (const sense of meanings) {
      assert.equal(sense.partOfSpeech, '')
      assert.match(sense.meaning, /[ぁ-んァ-ヶ一-龠]/u, word)
    }
    assert.deepEqual(relatedWords, [])
  })
  const [takeUp] = searchEnglishWords(words, 'TAKE UP')
  assert.deepEqual(takeUp.refs, [867, 914])
  assert.deepEqual(takeUp.meanings.map(({ meaning }) => meaning), ['A(スポーツなど)を始める', 'Aを占める'])
})

test('idiom mode syncs the setting and keeps quiz progress separate from LEAP', () => {
  const values = new Map([['leaperStudySettings', '{"mode":"idioms","level":1}'], ['leapUsedWordIds', '[1]']])
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const store = createIdiomStore(words.length, () => storage)
  store.saveUsedWordIdsToLocalStorage([2])
  store.saveCheckedWordIdsToCookie([2])
  store.saveTotalQuizCountToLocalStorage(3)
  const filters = { ...defaultFilters(), range: { start: 1, end: 499 } }
  storage.setItem(store.FILTER_PREFERENCES_KEY, JSON.stringify(filters))
  assert.deepEqual(store.readFilterPreferences(), filters)
  assert.throws(() => store.validateFilters({ ...filters, range: { start: 1, end: 500 } }))
  assert.deepEqual(store.getUsedWordIdsFromLocalStorage(), [2])
  assert.deepEqual(store.getCheckedWordIdsFromCookie(), [2])
  assert.equal(store.getTotalQuizCountFromLocalStorage(), 3)
  const shared = validateBrowserData(readBrowserData(storage))
  assert.equal(shared.settings.study.mode, 'idioms')
  assert.deepEqual(shared.usedIds, [1])
  assert.deepEqual(shared.checkedIds, [])
  assert.equal(shared.totalCount, 0)
})
