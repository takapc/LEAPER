import { meaningsToText, PART_OF_SPEECH_LABELS } from './meanings.js'

export const MEANING_COUNT_TAGS = {
  polysemous: 2,
  'three-or-more-meanings': 3,
}

export const WORD_TAG_LABELS = {
  ...PART_OF_SPEECH_LABELS,
  pronoun: '代名詞', interjection: '感動詞', determiner: '限定詞', other: 'その他',
  polysemous: '多義語',
  'three-or-more-meanings': '意味が3つ以上',
}

export const PART_RANGES = {
  part1: { start: 1, end: 400, label: 'Part 1' },
  part2: { start: 401, end: 1000, label: 'Part 2' },
  part3: { start: 1001, end: 1400, label: 'Part 3' },
  part4: { start: 1401, end: 2000, label: 'Part 4' },
  partExtra: { start: 2001, end: 2300, label: '＋α' },
}

export function formatMeaning(meanings) {
  if (Array.isArray(meanings)) {
    return meanings.length ? meanings.map((entry) => meaningsToText([entry])) : ['']
  }
  const meaning = meaningsToText(meanings)
  if (!meaning) return ['']

  const posLookahead = /(?=\[(?:自|他|名|形|前|副|接|助|動|熟)\])/
  const hasPosTag = /\[(?:自|他|名|形|前|副|接|助|動|熟)\]/.test(meaning)

  if (!hasPosTag) {
    const parts = meaning.split(/([①②③④⑤⑥⑦⑧⑨⑩])/)
    const lines = []
    let currentLine = ''

    for (const part of parts) {
      if (/[①②③④⑤⑥⑦⑧⑨⑩]/.test(part)) {
        if (currentLine.trim()) lines.push(currentLine.trim())
        currentLine = part
      } else {
        currentLine += part
      }
    }

    if (currentLine.trim()) lines.push(currentLine.trim())
    return lines.length > 0 ? lines : [meaning]
  }

  const lines = []
  meaning
    .split(posLookahead)
    .map((segment) => segment.trim())
    .filter(Boolean)
    .forEach((segment) => {
      const circleParts = segment.split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/)
      if (circleParts.length === 1) {
        lines.push(segment)
        return
      }

      const firstLine = `${circleParts[0]}${circleParts[1]}`.trim()
      if (firstLine) lines.push(firstLine)
      for (let index = 2; index < circleParts.length; index += 1) {
        const line = circleParts[index].trim()
        if (line) lines.push(line)
      }
    })

  return lines.length > 0 ? lines : [meaning]
}

export function filterWordsBySelectedParts(words, selectedParts, partRanges = PART_RANGES) {
  if (selectedParts.length === 0) return words

  return words.filter((word) =>
    selectedParts.some((partKey) => {
      const part = partRanges[partKey]
      return part && word.id >= part.start && word.id <= part.end
    }),
  )
}

/**
 * Require every selected part of speech; different meanings can satisfy each tag.
 */
export function filterWordsByPartOfSpeech(words, selectedPartOfSpeech) {
  if (selectedPartOfSpeech.length === 0) return words

  return words.filter((word) =>
    Array.isArray(word.meanings) && selectedPartOfSpeech.every((selectedPart) =>
      word.meanings.some(({ partOfSpeech, filterParts }) => filterParts ? filterParts.includes(selectedPart) : partOfSpeech === selectedPart),
    ),
  )
}

/** Polysemy counts individual registered senses, including senses of the same part of speech. */
export function filterWordsByTags(words, selectedTags) {
  const isMeaningCountTag = (tag) => Object.hasOwn(MEANING_COUNT_TAGS, tag)
  const minimumMeanings = Math.max(0, ...selectedTags.filter(isMeaningCountTag).map((tag) => MEANING_COUNT_TAGS[tag]))
  const taggedWords = filterWordsByPartOfSpeech(words, selectedTags.filter((tag) => !isMeaningCountTag(tag)))
  return minimumMeanings > 0
    ? taggedWords.filter((word) => Array.isArray(word.meanings) && word.meanings.length >= minimumMeanings)
    : taggedWords
}

/** Apply the active base range, mistake marks, and all selected tags together. */
export function filterWordsByCriteria(words, {
  selectedParts = [],
  isRangeActive = false,
  startRange = '',
  endRange = '',
  isCheckedOnlyActive = false,
  checkedWordIds = [],
  selectedTags = [],
  partRanges = PART_RANGES,
} = {}) {
  const start = Number(startRange)
  const end = Number(endRange)
  const baseWords = selectedParts.length > 0
    ? filterWordsBySelectedParts(words, selectedParts, partRanges)
    : isRangeActive && start > 0 && end >= start
      ? words.filter((word) => word.id >= start && word.id <= end)
      : words
  const checkedWords = isCheckedOnlyActive
    ? baseWords.filter((word) => checkedWordIds.includes(word.id))
    : baseWords

  return filterWordsByTags(checkedWords, selectedTags)
}

export function searchEnglishWords(words, query, limit = 10) {
  if (!/[a-z]/i.test(query)) return []
  return searchWords(words, query, 'en', limit)
}

export function searchWords(words, query, language, limit = 10) {
  const normalizedQuery = query.trim().toLocaleLowerCase(language)
  if (!normalizedQuery) return []

  return words
    .filter((word) => word.word.toLocaleLowerCase(language).includes(normalizedQuery))
    .sort((a, b) => {
      const aWord = a.word.toLocaleLowerCase(language)
      const bWord = b.word.toLocaleLowerCase(language)
      const aStartsWith = aWord.startsWith(normalizedQuery)
      const bStartsWith = bWord.startsWith(normalizedQuery)
      if (aStartsWith !== bStartsWith) return aStartsWith ? -1 : 1
      return aWord.localeCompare(bWord, language)
    })
    .slice(0, limit)
}

export function pickRandomUnusedWord(words, usedIds, random = Math.random) {
  const usedIdSet = new Set(usedIds)
  const availableWords = words.filter((word) => !usedIdSet.has(word.id))
  if (availableWords.length === 0) return null

  return availableWords[Math.floor(random() * availableWords.length)]
}

/** Start a new cycle for these words while retaining progress outside the active pool. */
export function resetUsedWordIdsForWords(usedIds, words) {
  const wordIds = new Set(words.map((word) => word.id))
  return usedIds.filter((id) => !wordIds.has(id))
}
