import { lazy, Suspense, useState, useEffect, useRef } from 'react'
import {
  Box,
  Container,
  Heading,
  VStack,
  Text,
  Button,
  Card,
  CardBody,
  HStack,
  Spinner,
  Alert,
  AlertIcon,
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  useColorModeValue,
  Flex,
  IconButton,
  Progress,
} from '@chakra-ui/react'
import { useToast } from '@chakra-ui/react'
import { CloseIcon } from '@chakra-ui/icons'
import {
  getLocalWordData,
  getUsedWordIdsFromLocalStorage,
  saveUsedWordIdsToLocalStorage,
  clearUsedWordIdsFromLocalStorage,
  getCheckedWordIdsFromCookie,
  saveCheckedWordIdsToCookie,
  clearCheckedWordIdsFromCookie,
} from './utils/wordData'
import {
  getTotalQuizCountFromLocalStorage,
  saveTotalQuizCountToLocalStorage,
} from './utils/learningStats'
import {
  getPendingGlobalQuizCount,
  queueGlobalQuizIncrement,
  queueInitialGlobalQuizCount,
  syncGlobalQuizCount,
} from './utils/globalQuizCount'
import { DataImporter } from './components/DataImporter'
import { PronounceButton } from './components/PronounceButton'
import { RelatedWordsModal } from './components/RelatedWordsModal'
import { RangeSelector } from './components/RangeSelector'
import { WordSearch } from './components/WordSearch'
import packageJson from '../package.json'
import {
  filterWordsByCriteria,
  WORD_TAG_LABELS,
  formatMeaning,
  PART_RANGES,
  pickRandomUnusedWord,
  resetUsedWordIdsForWords,
} from './utils/quizLogic'
import { getPartOfSpeechTags } from './utils/meanings'
import { defaultFilters, FILTER_PREFERENCES_KEY, readFilterPreferences, validateFilters } from './utils/browserData.js'
import { notifyStudyChange, REMOTE_STUDY_CHANGE } from './utils/syncEvents.js'
import { isImportedDataset, setImportedDataset } from './utils/studyDataset.js'

const ShogiDialog = lazy(() => import('./components/ShogiDialog.jsx'))

const defaultServices = {
  getUsedWordIdsFromLocalStorage, saveUsedWordIdsToLocalStorage, clearUsedWordIdsFromLocalStorage,
  getCheckedWordIdsFromCookie, saveCheckedWordIdsToCookie,
  getTotalQuizCountFromLocalStorage, saveTotalQuizCountToLocalStorage,
  readFilterPreferences, validateFilters, FILTER_PREFERENCES_KEY,
}

function App({ restoreOnly = false, dataset = null, dataControl = null } = {}) {
  const {
    getUsedWordIdsFromLocalStorage, saveUsedWordIdsToLocalStorage, clearUsedWordIdsFromLocalStorage,
    getCheckedWordIdsFromCookie, saveCheckedWordIdsToCookie,
    getTotalQuizCountFromLocalStorage, saveTotalQuizCountToLocalStorage,
    readFilterPreferences, validateFilters, FILTER_PREFERENCES_KEY,
  } = dataset?.services ?? defaultServices
  const [shogi, setShogi] = useState(null)
  const [initialPreferences] = useState(readFilterPreferences)
  const activePreferences = useRef(initialPreferences)
  const [words, setWords] = useState([]) // 全単語データ
  const [filteredWords, setFilteredWords] = useState([]) // フィルタリングされた単語データ
  const [currentWord, setCurrentWord] = useState(null)
  const [showAnswer, setShowAnswer] = useState(false)
  const [isPartOfSpeechHintEnabled, setIsPartOfSpeechHintEnabled] = useState(initialPreferences.hint)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [usedWordIds, setUsedWordIds] = useState(() => {
    // 一度出題された単語IDをローカルストレージから復元
    // - 復元に失敗した場合でもアプリが落ちないように空配列を返す
    return getUsedWordIdsFromLocalStorage()
  })
  const usedWordIdsRef = useRef(usedWordIds)
  const [totalQuizCount, setTotalQuizCount] = useState(() => getTotalQuizCountFromLocalStorage())
  const [globalQuizCount, setGlobalQuizCount] = useState(null)
  const [globalQuizCountStatus, setGlobalQuizCountStatus] = useState('loading')
  const [navigation, setNavigation] = useState({ history: [], index: -1 })
  const { history: wordHistory, index: historyIndex } = navigation
  const canGoPrevious = historyIndex > 0
  const toast = useToast() // モダンなトースト通知用

  // 範囲指定の状態
  const [startRange, setStartRange] = useState(initialPreferences.range?.start.toString() || '')
  const [endRange, setEndRange] = useState(initialPreferences.range?.end.toString() || '')
  const [isRangeActive, setIsRangeActive] = useState(initialPreferences.selectedParts.length > 0 || Boolean(initialPreferences.range))
  const [isCheckedOnlyActive, setIsCheckedOnlyActive] = useState(initialPreferences.checkedOnly)
  // Keep quiz membership stable until the mistake-only filter is turned off.
  const [checkedOnlyWordIds, setCheckedOnlyWordIds] = useState(initialPreferences.checkedPoolIds)
  const [selectedTags, setSelectedTags] = useState(initialPreferences.selectedTags)
  const [filterError, setFilterError] = useState('')
  const [appliedRange, setAppliedRange] = useState({ start: initialPreferences.range?.start.toString() || '', end: initialPreferences.range?.end.toString() || '' })
  const [checkedWordIds, setCheckedWordIds] = useState(() => getCheckedWordIdsFromCookie())
  const [selectedParts, setSelectedParts] = useState(initialPreferences.selectedParts) // ['part1', 'part2', ...] 複数選択可能
  const [isAutoPlay, setIsAutoPlay] = useState(false)
  const [autoPlayProgress, setAutoPlayProgress] = useState(0)
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false)
  const resetCancelRef = useRef()
  const handleNextRef = useRef(() => {})
  const globalQuizCountTimerRef = useRef()
  const AUTO_PLAY_MS = 3000
  const AUTO_PLAY_REVEAL_MS = 1500

  const partRanges = dataset?.partRanges ?? (dataset ? {} : PART_RANGES)
  const rangeGroupLabel = dataset?.rangeGroupLabel ?? 'Part'
  const supportsPartOfSpeech = !dataset?.partOfSpeechLabels || Object.keys(dataset.partOfSpeechLabels).length > 0

  // 背景色とテキスト色の設定
  const bgColor = useColorModeValue('gray.50', 'gray.900')
  const cardBg = useColorModeValue('white', 'gray.800')

  useEffect(() => () => setImportedDataset(false), [])

  // Persist applied conditions only; unfinished numeric input stays local to this screen.
  useEffect(() => {
    if (isImportedDataset()) return
    try {
      const preferences = validateFilters({
        selectedParts, selectedTags,
        range: selectedParts.length === 0 && isRangeActive
          ? { start: Number(appliedRange.start), end: Number(appliedRange.end) } : null,
        checkedOnly: isCheckedOnlyActive, checkedPoolIds: isCheckedOnlyActive ? checkedOnlyWordIds : [],
        hint: isPartOfSpeechHintEnabled,
      })
      activePreferences.current = preferences
      const value = JSON.stringify(preferences)
      if (localStorage.getItem(FILTER_PREFERENCES_KEY) !== value) {
        localStorage.setItem(FILTER_PREFERENCES_KEY, value)
        if (!dataset) notifyStudyChange()
      }
    } catch { /* Storage may be blocked; special cards are not saved as ordinary ranges. */ }
  }, [selectedParts, selectedTags, isRangeActive, appliedRange, isCheckedOnlyActive, checkedOnlyWordIds, isPartOfSpeechHintEnabled])

  useEffect(() => {
    const receive = (event) => {
      if (dataset || !words.length) return
      const data = event.detail
      if (isImportedDataset()) { setTotalQuizCount(data.totalCount); return }
      let preferences = data.settings.filters
      let nextWords = filterWordsByCriteria(words, {
        selectedParts: preferences.selectedParts, selectedTags: preferences.selectedTags,
        isRangeActive: Boolean(preferences.range), startRange: preferences.range?.start,
        endRange: preferences.range?.end, isCheckedOnlyActive: preferences.checkedOnly,
        checkedWordIds: preferences.checkedPoolIds,
      })
      if (!nextWords.length) {
        preferences = defaultFilters()
        nextWords = words
        setFilterError('受け取った条件に一致する単語がないため、絞り込みを解除しました。')
      }
      usedWordIdsRef.current = data.usedIds
      setUsedWordIds(data.usedIds)
      setCheckedWordIds(data.checkedIds)
      setTotalQuizCount(data.totalCount)
      if (JSON.stringify(activePreferences.current) !== JSON.stringify(preferences)) {
        activePreferences.current = preferences
        setSelectedParts(preferences.selectedParts)
        setSelectedTags(preferences.selectedTags)
        setAppliedRange({ start: preferences.range?.start.toString() || '', end: preferences.range?.end.toString() || '' })
        setStartRange(preferences.range?.start.toString() || '')
        setEndRange(preferences.range?.end.toString() || '')
        setIsRangeActive(Boolean(preferences.range) || preferences.selectedParts.length > 0)
        setIsCheckedOnlyActive(preferences.checkedOnly)
        setCheckedOnlyWordIds(preferences.checkedPoolIds)
        setIsPartOfSpeechHintEnabled(preferences.hint)
      }
      if (nextWords.map((word) => word.id).join(',') !== filteredWords.map((word) => word.id).join(',')) {
        setIsAutoPlay(false)
        setFilteredWords(nextWords)
        resetNavigation()
        const card = nextWords.find((word) => word.id === currentWord?.id) || nextWords[0]
        showWord(card, { addToHistory: true }) // Receiving data is not a new quiz draw.
      }
    }
    window.addEventListener(REMOTE_STUDY_CHANGE, receive)
    return () => window.removeEventListener(REMOTE_STUDY_CHANGE, receive)
  }, [words, filteredWords, currentWord])

  // 単語データの読み込み
  useEffect(() => {
    loadWordData()
  }, [])

  const refreshGlobalQuizCount = () => {
    setGlobalQuizCountStatus('loading')
    return syncGlobalQuizCount()
      .then((serverCount) => {
        setGlobalQuizCount(serverCount + getPendingGlobalQuizCount())
        setGlobalQuizCountStatus('ready')
      })
      .catch((syncError) => {
        console.error('共有累計語数の同期に失敗しました:', syncError)
        setGlobalQuizCountStatus('unavailable')
      })
  }

  useEffect(() => {
    // 既存ユーザーの端末内累計も、初回だけ共有カウンターへ移す。
    if (!dataset) queueInitialGlobalQuizCount(totalQuizCount)
    refreshGlobalQuizCount()

    const handleOnline = () => refreshGlobalQuizCount()
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('online', handleOnline)
      clearTimeout(globalQuizCountTimerRef.current)
    }
  }, [])

  const loadWordData = async () => {
    setImportedDataset(false)
    const storedUsedIds = getUsedWordIdsFromLocalStorage()
    usedWordIdsRef.current = storedUsedIds
    setUsedWordIds(storedUsedIds)
    setLoading(true)
    setError(null)

    try {
      // CORS の影響を受けないように、ローカルの JSON からデータを読み込む
      const loadedData = dataset ? dataset.words : getLocalWordData()

      if (loadedData && loadedData.length > 0) {
        setWords(loadedData)
        let initialWords = getFilteredWords({ wordList: loadedData })
        if (!initialWords.length) {
          initialWords = loadedData
          setSelectedParts([])
          setSelectedTags([])
          setIsRangeActive(false)
          setAppliedRange({ start: '', end: '' })
          setStartRange('')
          setEndRange('')
          setIsCheckedOnlyActive(false)
          setCheckedOnlyWordIds([])
          setFilterError('保存された条件に一致する単語がないため、絞り込みを解除しました。')
        }
        setFilteredWords(initialWords)
        if (restoreOnly) {
          resetNavigation()
          showWord(initialWords[0], { addToHistory: true })
        } else selectRandomWord(initialWords)
      } else {
        setError('単語データを取得できませんでした。')
      }
    } catch (err) {
      console.error('データ読み込みエラー:', err)
      setError('データの読み込みに失敗しました。ローカルJSONを確認してください。')
    } finally {
      setLoading(false)
    }
  }

  // データインポート後のコールバック
  const handleDataImported = (importedWords) => {
    setImportedDataset(true)
    setWords(importedWords)
    setError(null)
    setCheckedOnlyWordIds([])
    setCheckedWordIds([])
    clearCheckedWordIdsFromCookie()
    setIsCheckedOnlyActive(false)
    // データセットが変わったタイミングで出題済みキャッシュをクリア
    // - 古いIDが新しいデータとずれている可能性があるため
    usedWordIdsRef.current = []
    setUsedWordIds([])
    clearUsedWordIdsFromLocalStorage()
    resetNavigation()
    const filtered = getFilteredWords({ wordList: importedWords, checkedOnly: false })
    if (filtered.length === 0) {
      setError('現在の絞り込み条件に一致する単語がありませんでした。')
      return
    }
    setFilteredWords(filtered)
    selectRandomWord(filtered)
  }

  const getFilteredWords = ({
    wordList = words,
    activeParts = selectedParts,
    rangeActive = isRangeActive,
    rangeStart = appliedRange.start,
    rangeEnd = appliedRange.end,
    checkedOnly = isCheckedOnlyActive,
    checkedIds = isCheckedOnlyActive ? checkedOnlyWordIds : checkedWordIds,
    tags = selectedTags,
  } = {}) => {
    return filterWordsByCriteria(wordList, {
      selectedParts: activeParts,
      isRangeActive: rangeActive,
      startRange: rangeStart,
      endRange: rangeEnd,
      isCheckedOnlyActive: checkedOnly,
      checkedWordIds: checkedIds,
      selectedTags: tags,
      partRanges,
    })
  }

  const useFilteredWords = (nextWords) => {
    setFilteredWords(nextWords)
    setError(null)
    setFilterError('')
    resetNavigation()
    selectRandomWord(nextWords)
  }

  // 範囲を適用
  const applyRange = (wordList = words, start = null, end = null) => {
    const startNum = start !== null ? start : parseInt(startRange)
    let endNum = end !== null ? end : parseInt(endRange)

    // 裏技: 開始2009 / 終了213 で感謝カードを表示
    if (!dataset && startNum === 2009 && endNum === 213) {
      const thankYouWord = {
        id: 2009213,
        word: 'Thank you for using!',
        meanings: [{ partOfSpeech: '', meaning: 'ご利用ありがとうございました！' }],
      }

      setFilteredWords([thankYouWord])
      setIsRangeActive(true)
      setCheckedOnlyWordIds([])
      setIsCheckedOnlyActive(false)
      setSelectedTags([])
      setFilterError('')
      setAppliedRange({ start: '2009', end: '213' })
      setSelectedParts([])
      setError(null)
      setStartRange('2009')
      setEndRange('213')
      resetNavigation()
      showWord(thankYouWord, { addToHistory: true })
      return
    }

    if (endNum === null && words.length > 0) {
      endNum = Math.max(...words.map(w => w.id))
    }

    if (!startNum || !endNum) return

    if (startNum > endNum) {
      setFilterError('開始No.は終了No.以下で指定してください。現在の出題条件は変更していません。')
      return
    }

    const minId = Math.min(startNum, endNum)
    const maxId = Math.max(startNum, endNum)
    const filtered = getFilteredWords({
      wordList,
      activeParts: [],
      rangeActive: true,
      rangeStart: minId,
      rangeEnd: maxId,
    })

    if (filtered.length === 0) {
      setFilterError(`No. ${minId}～${maxId} と現在のタグに一致する単語がありません。出題条件は変更していません。`)
      return
    }

    setIsRangeActive(true)
    setAppliedRange({ start: minId.toString(), end: maxId.toString() })
    setSelectedParts([])
    setStartRange(minId.toString())
    setEndRange(maxId.toString())
    useFilteredWords(filtered)
  }

  const toggleCurrentWordChecked = () => {
    if (!currentWord) return

    const updatedIds = checkedWordIds.includes(currentWord.id)
      ? checkedWordIds.filter((id) => id !== currentWord.id)
      : [...checkedWordIds, currentWord.id]
    saveCheckedWordIdsToCookie(updatedIds)
    setCheckedWordIds(updatedIds)

  }

  const toggleCheckedOnly = () => {
    const nextCheckedOnly = !isCheckedOnlyActive
    const filtered = getFilteredWords({ checkedOnly: nextCheckedOnly, checkedIds: checkedWordIds })

    if (filtered.length === 0) {
      toast({
        title: 'この条件に間違えた問題がありません',
        description: '単語カード左上のバツボタンから、出題したい問題を選んでください。',
        status: 'info',
        duration: 3000,
        isClosable: true,
        position: 'top',
      })
      return
    }

    setCheckedOnlyWordIds(nextCheckedOnly ? [...checkedWordIds] : [])
    setIsCheckedOnlyActive(nextCheckedOnly)
    useFilteredWords(filtered)
  }

  const toggleTag = (tag) => {
    const nextTags = tag
      ? (selectedTags.includes(tag)
          ? selectedTags.filter((selectedTag) => selectedTag !== tag)
          : [...selectedTags, tag])
      : []
    const filtered = getFilteredWords({ tags: nextTags })

    if (filtered.length === 0) {
      setFilterError('選択したタグをすべて満たす単語が、この出題範囲にありません。出題条件は変更していません。')
      return
    }

    setSelectedTags(nextTags)
    useFilteredWords(filtered)
  }

  // Partを選択/解除して範囲を適用
  const togglePart = (partKey) => {
    if (!partRanges[partKey]) return

    const nextSelectedParts = selectedParts.includes(partKey)
      ? selectedParts.filter((part) => part !== partKey)
      : [...selectedParts, partKey]
    const filtered = getFilteredWords({
      activeParts: nextSelectedParts,
      rangeActive: nextSelectedParts.length > 0,
      rangeStart: '',
      rangeEnd: '',
    })

    if (filtered.length === 0) {
      setFilterError(`選択した${rangeGroupLabel}と現在のタグに一致する単語がありません。出題条件は変更していません。`)
      return
    }

    setSelectedParts(nextSelectedParts)
    setIsRangeActive(nextSelectedParts.length > 0)
    setAppliedRange({ start: '', end: '' })
    setStartRange('')
    setEndRange('')
    useFilteredWords(filtered)
  }

  // Partまたは番号の範囲だけをリセットする
  const resetRange = () => {
    const nextWords = getFilteredWords({
      activeParts: [],
      rangeActive: false,
      rangeStart: '',
      rangeEnd: '',
    })
    if (nextWords.length === 0) {
      toast({ title: '残っている絞り込み条件に一致する単語がありません', status: 'info', duration: 3000, isClosable: true, position: 'top' })
      return
    }

    setStartRange('')
    setEndRange('')
    setAppliedRange({ start: '', end: '' })
    setIsRangeActive(false)
    setSelectedParts([])
    useFilteredWords(nextWords)
  }

  // 出題履歴をリセット
  const resetNavigation = () => {
    setNavigation({ history: [], index: -1 })
  }

  // 単語を表示（必要に応じて履歴にも追加）
  const showWord = (word, { addToHistory = false } = {}) => {
    setCurrentWord(word)
    setShowAnswer(false)

    if (addToHistory) {
      setNavigation(({ history, index }) => {
        const truncated = history.slice(0, index + 1)
        const newHistory = [...truncated, word]
        return { history: newHistory, index: newHistory.length - 1 }
      })
    }
  }

  // ランダムに単語を選択
  const selectRandomWord = (wordList = filteredWords) => {
    if (wordList.length === 0) return

    // 既に出題済みの単語IDを除外したリストを作成
    const nextUnusedWord = pickRandomUnusedWord(wordList, usedWordIdsRef.current)

    // 現在の範囲内の全単語が出題済みの場合
    if (!nextUnusedWord) {
      // 現在の出題範囲だけをリセットし、範囲外の進捗を保持する
      const remainingUsedIds = resetUsedWordIdsForWords(usedWordIdsRef.current, wordList)

      toast({
        title: 'この範囲の単語をすべて出題しました',
        description: 'この範囲の出題済み履歴だけをリセットして、再度出題を開始します。',
        status: 'info',
        duration: 4000,
        isClosable: true,
        position: 'top',
      })

      // リセット後は、その範囲（または全体）から改めてランダムに1問出題
      const randomIndex = Math.floor(Math.random() * wordList.length)
      const nextWord = wordList[randomIndex]

      showWord(nextWord, { addToHistory: true })

      // 範囲外の履歴と、新しいサイクルの最初の単語を保存する
      const updated = [...remainingUsedIds, nextWord.id]
      usedWordIdsRef.current = updated
      setUsedWordIds(updated)
      saveUsedWordIdsToLocalStorage(updated)
      incrementTotalQuizCount()

      return
    }

    // まだ出題されていない単語の中からランダムに選択
    const nextWord = nextUnusedWord

    showWord(nextWord, { addToHistory: true })

    // 出題済みIDをキャッシュに追加してローカルストレージにも保存
    const updated = [...usedWordIdsRef.current, nextWord.id]
    usedWordIdsRef.current = updated
    setUsedWordIds(updated)
    saveUsedWordIdsToLocalStorage(updated)
    incrementTotalQuizCount()
  }

  const incrementTotalQuizCount = () => {
    queueGlobalQuizIncrement()
    setGlobalQuizCount((count) => count === null ? null : count + 1)
    clearTimeout(globalQuizCountTimerRef.current)
    globalQuizCountTimerRef.current = setTimeout(refreshGlobalQuizCount, 5000)

    setTotalQuizCount((count) => {
      const updated = count + 1
      saveTotalQuizCountToLocalStorage(updated)
      return updated
    })
  }

  const handleSearchWordSelect = (word) => {
    setIsAutoPlay(false)
    showWord(word, { addToHistory: true })
  }

  // 前の問題へ
  const handlePrevious = () => {
    if (!canGoPrevious) return

    const newIndex = historyIndex - 1
    setNavigation({ history: wordHistory, index: newIndex })
    setCurrentWord(wordHistory[newIndex])
    setShowAnswer(false)
  }

  // 次の問題へ
  const handleNext = () => {
    if (historyIndex < wordHistory.length - 1) {
      const newIndex = historyIndex + 1
      setNavigation({ history: wordHistory, index: newIndex })
      setCurrentWord(wordHistory[newIndex])
      setShowAnswer(false)
      return
    }

    selectRandomWord(filteredWords)
  }

  // 最新の handleNext を ref に保持（自動再生から参照）
  handleNextRef.current = handleNext

  // 自動再生: 3秒ごとに次のカードへ（2.5秒で答え表示、経過をプログレスバー表示）
  useEffect(() => {
    if (!isAutoPlay) {
      setAutoPlayProgress(0)
      return undefined
    }

    setShowAnswer(false)
    const start = performance.now()
    let rafId
    let revealed = false
    let advanced = false

    const tick = (now) => {
      const elapsed = now - start
      setAutoPlayProgress(Math.min(100, (elapsed / AUTO_PLAY_MS) * 100))

      if (elapsed >= AUTO_PLAY_REVEAL_MS && !revealed) {
        revealed = true
        setShowAnswer(true)
      }

      if (elapsed >= AUTO_PLAY_MS && !advanced) {
        advanced = true
        handleNextRef.current()
        return
      }

      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)

    return () => cancelAnimationFrame(rafId)
  }, [isAutoPlay, currentWord?.id])

  // 自動再生中は、開始クリック以外の操作で停止
  useEffect(() => {
    if (!isAutoPlay) return undefined

    let armed = false
    const armTimer = setTimeout(() => {
      armed = true
    }, 0)

    const stopAutoPlay = (event) => {
      if (!armed) return
      // 間違えた問題のマーク操作では停止しない
      if (event.target?.closest?.('[data-auto-play-ignore]')) return
      setIsAutoPlay(false)
    }

    document.addEventListener('pointerdown', stopAutoPlay, true)
    document.addEventListener('keydown', stopAutoPlay, true)

    return () => {
      clearTimeout(armTimer)
      document.removeEventListener('pointerdown', stopAutoPlay, true)
      document.removeEventListener('keydown', stopAutoPlay, true)
    }
  }, [isAutoPlay])

  const handleStartAutoPlay = () => {
    // 再生中のクリックは pointerdown 側で停止する（ここでは再開しない）
    if (isAutoPlay) return
    setIsAutoPlay(true)
  }

  // 答えを表示/非表示
  const handleToggleAnswer = () => {
    setShowAnswer(!showAnswer)
  }

  // 出題済みキャッシュをリセット
  const handleResetCache = () => {
    // ローカル状態とローカルストレージの両方をクリア
    usedWordIdsRef.current = []
    setUsedWordIds([])
    clearUsedWordIdsFromLocalStorage()
    resetNavigation()

    // 現在の範囲から改めてランダムに1問出題
    if (filteredWords.length > 0) {
      selectRandomWord(filteredWords)
    }
  }

  // 現在の出題範囲における進捗
  const completedInRange = filteredWords.filter((word) => usedWordIds.includes(word.id)).length
  const totalInRange = filteredWords.length
  const progressPercent = totalInRange > 0 ? (completedInRange / totalInRange) * 100 : 0
  const currentPartOfSpeechTags = getPartOfSpeechTags(currentWord?.meanings)

  if (loading) {
    return (
      <Box minH="100vh" bg={bgColor} py={10}>
        <Container maxW="container.md">
          <Flex justify="center" align="center" minH="50vh">
            <VStack spacing={4}>
              <Spinner size="xl" />
              <Text>単語データを読み込んでいます...</Text>
            </VStack>
          </Flex>
        </Container>
      </Box>
    )
  }

  if (error) {
    return (
      <Box minH="100vh" bg={bgColor} py={10}>
        <Container maxW="container.md">
          <VStack spacing={4}>
            <Alert status="error" mb={4}>
              <AlertIcon />
              {error}
            </Alert>
            <HStack spacing={4}>
              <Button onClick={loadWordData} colorScheme="blue">
                再試行
              </Button>
              {dataset ? dataControl : <DataImporter onDataImported={handleDataImported} />}
            </HStack>
          </VStack>
        </Container>
      </Box>
    )
  }

  return (
    <Box minH="100vh" bg={bgColor} py={{ base: 6, md: 10 }}>
      <Container maxW="container.md" px={{ base: 4, md: 0 }}>
        <VStack spacing={6} align="stretch">
          {/* ヘッダー */}
          <Box textAlign="center">
            <Heading as="h1" size={{ base: 'lg', md: 'xl' }} mb={2} pr={{ base: 12, md: 16 }} minH="44px">
              {dataset?.title ?? 'LEAP 英単語クイズ'}
            </Heading>
            <Text color="gray.600" fontSize="sm">
                {isRangeActive ? (
                  <>
                    {selectedParts.length > 0 ? (
                      <>
                        {selectedParts.map(key => partRanges[key].label).join(' + ')} ({filteredWords.length}語)
                      </>
                    ) : (
                      <>
                        No. {appliedRange.start}～{appliedRange.end} ({filteredWords.length}語)
                      </>
                    )}
                  </>
                ) : (
                  <>全{words.length}語からランダムに出題</>
                )}
                {isCheckedOnlyActive && <> ・ 間違えた問題のみ</>}
                {selectedTags.length > 0 && <> ・ {selectedTags.map((tag) => WORD_TAG_LABELS[tag]).join('・')}</>}
            </Text>
            <HStack justify="center" spacing={3} mt={1} flexWrap="wrap">
              <Text color="teal.600" fontSize="sm" fontWeight="bold">
                あなたの累計 {totalQuizCount.toLocaleString()}語
              </Text>
              <Text color="purple.600" fontSize="sm" fontWeight="bold">
                {globalQuizCountStatus === 'ready'
                  ? `みんなの累計 ${globalQuizCount.toLocaleString()}語`
                  : globalQuizCountStatus === 'unavailable'
                    ? 'みんなの累計 オフライン'
                    : 'みんなの累計 集計中…'}
              </Text>
            </HStack>
            {totalInRange > 0 && (
              <Box mt={3} mx="auto" maxW="280px" w="full">
                <HStack justify="space-between" mb={1}>
                  <Text fontSize="xs" color="gray.500">
                    進捗
                  </Text>
                  <Text fontSize="xs" color="gray.500">
                    {completedInRange} / {totalInRange}
                  </Text>
                </HStack>
                <Progress
                  value={progressPercent}
                  size="xs"
                  colorScheme="teal"
                  borderRadius="full"
                />
              </Box>
            )}
          </Box>

          <WordSearch words={words} onSelectWord={handleSearchWordSelect} language={dataset?.language}
            searchLabel={dataset?.searchLabel} searchExample={dataset?.searchExample} onShogi={() => setShogi(true)} />
          {shogi !== null && <Suspense fallback={null}>
            <ShogiDialog isOpen={shogi} onClose={() => setShogi(false)} />
          </Suspense>}

          {/* 単語カード */}
          {currentWord && (
            <Card bg={cardBg} boxShadow="lg" overflow="hidden">
              {isAutoPlay && (
                <Progress
                  value={autoPlayProgress}
                  size="xs"
                  colorScheme="purple"
                  borderRadius="0"
                  sx={{
                    '& > div': {
                      transition: 'none',
                    },
                  }}
                />
              )}
              <CardBody p={{ base: 3, md: 8 }}>
                <VStack spacing={{ base: 4, md: 6 }} align="stretch">
                  {/* 単語番号 */}
                  <HStack justify="space-between">
                    <IconButton
                      data-auto-play-ignore
                      aria-label={checkedWordIds.includes(currentWord.id) ? '間違えた問題から外す' : 'この問題を間違えた問題に追加'}
                      icon={<CloseIcon />}
                      colorScheme={checkedWordIds.includes(currentWord.id) ? 'red' : 'gray'}
                      variant={checkedWordIds.includes(currentWord.id) ? 'solid' : 'outline'}
                      onClick={toggleCurrentWordChecked}
                    />
                    <Text fontSize="sm" color="gray.500">
                      {Array.isArray(currentWord.refs) && `教材 ${currentWord.refs.join('・')} ｜ `}No. {currentWord.id}
                    </Text>
                  </HStack>

                  {/* 英単語 */}
                  <Flex
                    justify="center"
                    align="center"
                    gap={2}
                    py={{ base: 2, md: 4 }}
                    flexWrap="wrap"
                  >
                    <Text
                      as="span"
                      fontSize={{ base: '3xl', md: '5xl' }}
                      fontWeight="bold"
                      letterSpacing="wide"
                      wordBreak="break-word"
                      textAlign="center"
                      lineHeight="1"
                      display="inline-flex"
                      alignItems="center"
                    >
                      {currentWord.word}
                    </Text>
                    {dataset?.language !== 'ja' && <PronounceButton word={currentWord.word} />}
                  </Flex>

                  {/* 区切り線 */}
                  <Box borderTop="1px" borderColor="gray.200" />

                  {/* 意味（答え） */}
                  <Box
                    h={{ base: '140px', md: '200px' }}
                    display="flex"
                    flexDirection="column"
                    cursor="pointer"
                    onClick={handleToggleAnswer}
                  >
                    {showAnswer ? (
                      <>
                        <Text fontSize="sm" color="gray.500" mb={2}>
                          意味
                        </Text>
                        <Box flex="1" overflowY="auto" overflowWrap="anywhere">
                          <VStack align="stretch" spacing={2}>
                            {formatMeaning(currentWord.meanings).map((line, index) => (
                              <Text
                                key={index}
                                fontSize={{ base: 'md', md: 'lg' }}
                                lineHeight="tall"
                              >
                                {line}
                              </Text>
                            ))}
                          </VStack>
                        </Box>
                      </>
                    ) : (
                      isPartOfSpeechHintEnabled && currentPartOfSpeechTags.length > 0 ? (
                        <>
                          <Text fontSize="sm" color="gray.500" mb={2}>
                            品詞（タップで意味を表示）
                          </Text>
                          <Box flex="1" overflowY="auto" overflowWrap="anywhere">
                            <VStack align="stretch" spacing={2}>
                              {currentPartOfSpeechTags.map((tag, index) => (
                                <Text
                                  key={index}
                                  color="blue.600"
                                  fontSize={{ base: 'md', md: 'lg' }}
                                  fontWeight="bold"
                                  lineHeight="tall"
                                >
                                  {tag ? `[${tag}]` : '—'}
                                </Text>
                              ))}
                            </VStack>
                          </Box>
                        </>
                      ) : (
                        <Box
                          flex="1"
                          display="flex"
                          alignItems="center"
                          justifyContent="center"
                        >
                          <Text color="gray.400" fontSize="lg" textAlign="center">
                            ここをタップして答えを表示
                          </Text>
                        </Box>
                      )
                    )}
                  </Box>

                  {/* 関連語 */}
                  {Array.isArray(currentWord.relatedWords) && currentWord.relatedWords.length > 0 && (
                    <Flex justify="flex-end">
                      <RelatedWordsModal word={currentWord} />
                    </Flex>
                  )}
                </VStack>
              </CardBody>
            </Card>
          )}

          {/* 単語カード直下の問題移動 */}
          <HStack spacing={3} justify="center" w="full">
            <Button
              onClick={handlePrevious}
              colorScheme="gray"
              variant="outline"
              size="md"
              flex="1"
              maxW="220px"
              isDisabled={!canGoPrevious}
            >
              前の問題
            </Button>
            <Button
              onClick={handleNext}
              colorScheme="teal"
              size="md"
              flex="1"
              maxW="220px"
            >
              次の問題
            </Button>
          </HStack>

          {/* カード補助操作 */}
          <HStack spacing={3} justify="center" flexWrap="wrap" w="full">
            {supportsPartOfSpeech && <Button
              onClick={() => setIsPartOfSpeechHintEnabled((enabled) => !enabled)}
              colorScheme="blue"
              variant={isPartOfSpeechHintEnabled ? 'solid' : 'outline'}
              size="md"
              w="calc(50% - 6px)"
              maxW="220px"
              aria-pressed={isPartOfSpeechHintEnabled}
            >
              品詞ヒント {isPartOfSpeechHintEnabled ? 'ON' : 'OFF'}
            </Button>}
            <Button
              onClick={handleStartAutoPlay}
              colorScheme="purple"
              variant={isAutoPlay ? 'solid' : 'outline'}
              size="md"
              w="calc(50% - 6px)"
              maxW="220px"
            >
              {isAutoPlay ? '自動再生中…' : '自動再生'}
            </Button>
          </HStack>
          {isAutoPlay && (
            <Text fontSize="xs" color="purple.500" textAlign="center">
              画面を触ると自動再生を停止します
            </Text>
          )}

          {/* 範囲指定パネル */}
          <RangeSelector
            partOfSpeechLabels={dataset?.partOfSpeechLabels}
            cardBg={cardBg}
            checkedWordCount={checkedWordIds.length}
            endRange={endRange}
            isRangeActive={isRangeActive}
            isCheckedOnlyActive={isCheckedOnlyActive}
            maxWordId={words.length > 0 ? Math.max(...words.map((word) => word.id)) : 0}
            onApplyRange={() => applyRange()}
            onEndRangeChange={(value) => {
              setEndRange(value)
            }}
            onResetRange={resetRange}
            onToggleCheckedOnly={toggleCheckedOnly}
            onToggleTag={toggleTag}
            onStartRangeChange={(value) => {
              setStartRange(value)
            }}
            onTogglePart={togglePart}
            filterError={filterError}
            matchingWordCount={totalInRange}
            partRanges={partRanges}
            rangeGroupLabel={rangeGroupLabel}
            selectedTags={selectedTags}
            selectedParts={selectedParts}
            startRange={startRange}
          />

          {/* 誤操作を避けるため、履歴削除は範囲指定より下に配置 */}
          <Flex justify="center">
            <Button
              onClick={() => setIsResetConfirmOpen(true)}
              colorScheme="red"
              variant="outline"
              size="sm"
            >
              履歴を削除
            </Button>
          </Flex>

          <AlertDialog
            isOpen={isResetConfirmOpen}
            leastDestructiveRef={resetCancelRef}
            onClose={() => setIsResetConfirmOpen(false)}
            isCentered
          >
            <AlertDialogOverlay>
              <AlertDialogContent mx={4}>
                <AlertDialogHeader fontSize="lg" fontWeight="bold">
                  履歴を削除しますか？
                </AlertDialogHeader>

                <AlertDialogBody>
                  現在の出題済み履歴を削除します。累計学習語数と「間違えた問題」の記録は削除されません。
                </AlertDialogBody>

                <AlertDialogFooter>
                  <Button ref={resetCancelRef} onClick={() => setIsResetConfirmOpen(false)}>
                    キャンセル
                  </Button>
                  <Button
                    colorScheme="red"
                    ml={3}
                    onClick={() => {
                      setIsResetConfirmOpen(false)
                      handleResetCache()
                    }}
                  >
                    削除する
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialogOverlay>
          </AlertDialog>

          {/* フッター情報 */}
          <VStack spacing={2} textAlign="center" mt={4}>
            {dataset ? dataControl : <DataImporter onDataImported={handleDataImported} />}
            <Text fontSize="xs" color="gray.500">
              {dataset?.language !== 'ja' && (!dataset || dataControl) && (dataset ? '追加データは上のファイル選択から読み込めます' : 'データを更新する場合は「データをインポート」からJSONファイルを読み込めます')}
            </Text>
            <Text fontSize="xs" color="gray.500">
              データ出典: {dataset?.source ?? '受かる英語 - LEAP 改訂版 単語一覧'}
            </Text>
            <Text fontSize="xs" color="gray.500" fontWeight="semibold">
              LEAPER ver{packageJson.version}
            </Text>
          </VStack>
        </VStack>
      </Container>
    </Box>
  )
}

export default App
