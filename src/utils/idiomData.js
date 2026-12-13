import { validateFilters } from './browserData.js'
import { createLocalDatasetStore } from './localDatasetStore.js'
import { MEANING_COUNT_TAGS } from './quizLogic.js'

export function createIdiomStore(count, getStorage = () => localStorage) {
  return createLocalDatasetStore('leaper:idioms:', getStorage, (value) => {
    const filters = validateFilters(value)
    if (filters.selectedParts.length || filters.range?.end > count || filters.hint ||
      filters.checkedPoolIds.some((id) => id > count) ||
      filters.selectedTags.some((tag) => !Object.hasOwn(MEANING_COUNT_TAGS, tag))) {
      throw new Error('Invalid idiom filters')
    }
    return filters
  })
}
