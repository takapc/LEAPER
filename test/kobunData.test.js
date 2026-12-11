import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultBrowserData, defaultFilters, readBrowserData, validatePatch, diffBrowserData } from '../src/utils/browserData.js'
import { createKikutanStore } from '../src/utils/kikutanData.js'
import { adaptKobunData, createKobunStore } from '../src/utils/kobunData.js'
import { filterWordsByCriteria, searchWords } from '../src/utils/quizLogic.js'

const makeRows = () => Array.from({ length: 325 }, (_, index) => ({
  id: index + 1, word: `単語${index + 1}`, meanings: ['意味'],
}))

test('Kobun data preserves book numbers and makes each supplied sense available to the quiz', () => {
  const rows = makeRows()
  rows[0] = { id: 1, word: 'をかし', meanings: ['趣がある', 'おもしろい'] }
  const words = adaptKobunData(rows.reverse())
  assert.equal(words.length, 325)
  assert.equal(words.at(-1).id, 325)
  assert.deepEqual(searchWords(words, 'をか', 'ja'), [words[0]])
  assert.deepEqual(filterWordsByCriteria(words, { selectedTags: ['polysemous'] }), [words[0]])
  assert.throws(() => adaptKobunData(rows.slice(1)), /1〜325/)
  assert.throws(() => adaptKobunData([{ ...rows[0], id: 1 }, ...rows.slice(1)]), /重複/)
  assert.throws(() => adaptKobunData([{ ...rows[0], meanings: [' '] }, ...rows.slice(1)]), /No\. 325/)
})

test('Kobun imports and learning data stay in their own browser namespace', () => {
  const values = new Map([['leapUsedWordIds', '[1]']])
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const store = createKobunStore(() => storage)
  assert.deepEqual(store.readData(), [])
  const loaded = store.importData(makeRows())
  assert.throws(() => store.importData([]))
  assert.deepEqual(store.readData(), loaded)

  store.saveUsedWordIdsToLocalStorage([2])
  store.saveCheckedWordIdsToCookie([325])
  store.saveTotalQuizCountToLocalStorage(5)
  const preferences = { ...defaultFilters(), range: { start: 300, end: 325 }, checkedOnly: true, checkedPoolIds: [325] }
  storage.setItem(store.FILTER_PREFERENCES_KEY, JSON.stringify(store.validateFilters(preferences)))
  const reloaded = createKobunStore(() => storage)
  assert.deepEqual(reloaded.getUsedWordIdsFromLocalStorage(), [2])
  assert.deepEqual(reloaded.getCheckedWordIdsFromCookie(), [325])
  assert.equal(reloaded.getTotalQuizCountFromLocalStorage(), 5)
  assert.deepEqual(reloaded.readFilterPreferences(), preferences)
  assert.throws(() => store.validateFilters({ ...preferences, range: { start: 300, end: 326 } }))
  assert.deepEqual(createKikutanStore(() => storage).getUsedWordIdsFromLocalStorage(), [])

  storage.setItem('leaperStudySettings', JSON.stringify({ mode: 'kobun-325', level: 1 }))
  const shared = readBrowserData(storage)
  assert.deepEqual(shared.usedIds, [1])
  assert.deepEqual(shared.checkedIds, [])
  assert.equal(shared.totalCount, 0)
  assert.deepEqual(shared.settings.study, { mode: 'kobun-325', level: 1 })
  assert.deepEqual(validatePatch(diffBrowserData(defaultBrowserData(), shared)).settings.study, shared.settings.study)
})
