import { defaultFilters } from './browserData.js'

export function createLocalDatasetStore(prefix, getStorage, validateFilters) {
  const read = (key, fallback) => {
    try { return JSON.parse(getStorage().getItem(prefix + key)) ?? fallback } catch { return fallback }
  }
  const write = (key, value) => { getStorage().setItem(prefix + key, JSON.stringify(value)) }
  const safeWrite = (key, value) => { try { write(key, value) } catch { /* Keep the active session usable. */ } }
  const ids = (key) => {
    const value = read(key, [])
    return Array.isArray(value) ? [...new Set(value.filter((id) => Number.isSafeInteger(id) && id > 0))] : []
  }

  return {
    read, write,
    getUsedWordIdsFromLocalStorage: () => ids('used'),
    saveUsedWordIdsToLocalStorage: (value) => safeWrite('used', value),
    clearUsedWordIdsFromLocalStorage: () => safeWrite('used', []),
    getCheckedWordIdsFromCookie: () => ids('checked'),
    saveCheckedWordIdsToCookie: (value) => safeWrite('checked', value),
    getTotalQuizCountFromLocalStorage: () => {
      const value = read('total', 0)
      return Number.isSafeInteger(value) && value >= 0 ? value : 0
    },
    saveTotalQuizCountToLocalStorage: (value) => safeWrite('total', value),
    readFilterPreferences: () => {
      try { return validateFilters(read('filters', defaultFilters())) } catch { return defaultFilters() }
    },
    validateFilters,
    FILTER_PREFERENCES_KEY: prefix + 'filters',
  }
}
