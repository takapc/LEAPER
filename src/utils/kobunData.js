import { validateFilters } from './browserData.js'
import { createLocalDatasetStore } from './localDatasetStore.js'
import { MEANING_COUNT_TAGS } from './quizLogic.js'

export const KOBUN_TITLE = '古文単語325'
const WORD_COUNT = 325

export function adaptKobunData(data) {
  if (!Array.isArray(data) || data.length !== WORD_COUNT) {
    throw new Error(`No. 1〜${WORD_COUNT}を含むJSONファイルを選んでください。`)
  }
  const ids = new Set()
  return data.map((row) => {
    const { id, word, meanings } = row ?? {}
    if (!Number.isInteger(id) || id < 1 || id > WORD_COUNT || ids.has(id)) {
      throw new Error(`番号が範囲外か重複しています（${id ?? '番号なし'}）。`)
    }
    ids.add(id)
    if (typeof word !== 'string' || !word.trim() || !Array.isArray(meanings) || !meanings.length ||
      meanings.some((meaning) => typeof meaning !== 'string' || !meaning.trim())) {
      throw new Error(`No. ${id} の単語または意味の形式が正しくありません。`)
    }
    return { id, word: word.trim(), meanings: meanings.map((meaning) => ({ partOfSpeech: '', meaning: meaning.trim() })), relatedWords: [] }
  }).sort((a, b) => a.id - b.id)
}

function validateKobunFilters(value) {
  const filters = validateFilters(value)
  if (filters.selectedParts.length || filters.range?.end > WORD_COUNT ||
    filters.checkedPoolIds.some((id) => id > WORD_COUNT) ||
    filters.selectedTags.some((tag) => !Object.hasOwn(MEANING_COUNT_TAGS, tag)) || filters.hint) {
    throw new Error('Invalid Kobun filters')
  }
  return filters
}

export function createKobunStore(getStorage = () => localStorage) {
  const store = createLocalDatasetStore('leaper:kobun-325:', getStorage, validateKobunFilters)
  return {
    ...store,
    readData() {
      const value = store.read('data', null)
      return value === null ? [] : adaptKobunData(value)
    },
    importData(value) {
      const words = adaptKobunData(value)
      store.write('data', value)
      return words
    },
  }
}
