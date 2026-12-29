import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Input, Badge, Box, Button, IconButton, FormControl, FormLabel, HStack, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay, Radio, RadioGroup, Select, Stack, Text, useColorModeValue } from '@chakra-ui/react'
import { SettingsIcon } from '@chakra-ui/icons'
import App from './App'
import idioms from './data/idioms.json'
import { createIdiomStore } from './utils/idiomData.js'
import { KikutanQuiz } from './components/KikutanQuiz'
import { KobunQuiz } from './components/KobunQuiz'
import { SvlQuiz } from './components/SvlQuiz'
import { InorganicQuiz } from './components/InorganicQuiz'
import { levelLabel, readStudySettings, saveStudySettings, SVL_LEVELS } from './utils/svlData'
import { BrowserSyncSettings } from './components/BrowserSyncSettings'
import { AdminSettings } from './components/AdminSettings'
import { browserSyncClient } from './utils/browserSync.js'
import { REMOTE_STUDY_CHANGE } from './utils/syncEvents.js'
import { customDataset, importDeck, readActiveDeck, readDecks, saveActiveDeck } from './utils/customDeck.js'
import { KOBUN_TITLE } from './utils/kobunData.js'

const idiomDataset = {
  title: 'イディオム',
  words: idioms,
  services: createIdiomStore(idioms.length),
  partOfSpeechLabels: {},
  searchLabel: 'イディオムを検索',
  searchExample: '例: look up',
  source: 'Next Stage Part 3「イディオムリスト」',
}

export default function StudyApp() {
  const [settings, setSettings] = useState(readStudySettings)
  const [decks, setDecks] = useState(readDecks)
  const [active, setActive] = useState(() => readActiveDeck(decks))
  const dataset = useMemo(() => active && customDataset(active), [active])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(settings)
  const [isOpen, setIsOpen] = useState(false)
  const [restoreOnly, setRestoreOnly] = useState(false)
  const initialFocusRef = useRef()
  const currentSettings = useRef(settings)
  currentSettings.current = settings
  const bg = useColorModeValue('gray.50', 'gray.900')
  useEffect(() => browserSyncClient.start(), [])
  useEffect(() => {
    const receive = (event) => {
      const incoming = event.detail.settings.study
      if (incoming.mode === currentSettings.current.mode && incoming.level === currentSettings.current.level) return
      setRestoreOnly(true)
      setSettings(event.detail.settings.study)
      setDraft((current) => current.mode.startsWith('custom:') ? current : incoming)
    }
    window.addEventListener(REMOTE_STUDY_CHANGE, receive)
    return () => window.removeEventListener(REMOTE_STUDY_CHANGE, receive)
  }, [])
  const quiz = {
    idioms: <App key="idioms" dataset={idiomDataset} restoreOnly={restoreOnly} />,
    leap: <App restoreOnly={restoreOnly} />,
    'kikutan-super': <KikutanQuiz restoreOnly={restoreOnly} />,
    svl: <SvlQuiz key={settings.level} level={settings.level} restoreOnly={restoreOnly} />,
    inorganic: <InorganicQuiz />,
    'kobun-325': <KobunQuiz restoreOnly={restoreOnly} />,
  }[settings.mode]

  return (
    <Box bg={bg} position="relative">
      <IconButton
        aria-label="設定"
        icon={<SettingsIcon />}
        variant="ghost"
        position="absolute"
        top={{ base: 6, md: 10 }}
        right={{ base: 4, md: 6 }}
        zIndex={1}
        boxSize="44px"
        onClick={() => {
          setError('')
          setDraft(active ? { ...settings, mode: 'custom:' + active.name } : settings)
          setIsOpen(true)
        }}
      />
      {active ? <App key={'custom:' + active.name} dataset={dataset} /> : quiz}
      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} initialFocusRef={initialFocusRef} isCentered scrollBehavior="inside">
        <ModalOverlay />
        <ModalContent mx={4}>
          <ModalHeader>設定</ModalHeader>
          <ModalCloseButton aria-label="設定を閉じる" />
          <ModalBody>
            <Stack spacing={6}>
              <FormControl as="fieldset">
                <FormLabel as="legend">学習モード</FormLabel>
                <RadioGroup value={draft.mode} onChange={(mode) => setDraft((value) => ({ ...value, mode }))}>
                  <Stack spacing={4}>
                    <Radio value="leap" ref={initialFocusRef}>LEAP</Radio>
                    <Radio value="kikutan-super">キクタンSuper</Radio>
                    <Radio value="idioms">{idiomDataset.title}</Radio>
                    <Radio value="kobun-325">{KOBUN_TITLE}</Radio>
                    <Radio value="svl"><HStack><Text>SVL12000</Text><Badge colorScheme="purple">ベータ</Badge></HStack></Radio>
                    <Radio value="inorganic">無機化学</Radio>
                    {decks.map(({ name, words }) => (
                      <Radio key={name} value={'custom:' + name} minH="40px">
                        <Text overflowWrap="anywhere">{name}（{words.length}問）</Text>
                      </Radio>
                    ))}
                  </Stack>
                </RadioGroup>
              </FormControl>
              {draft.mode === 'svl' && <>
                <FormControl>
                  <FormLabel htmlFor="svl-level">レベル</FormLabel>
                  <Select id="svl-level" value={draft.level} onChange={(event) => setDraft((value) => ({ ...value, level: Number(event.target.value) }))}>
                    {SVL_LEVELS.map((level) => <option key={level} value={level}>{levelLabel(level)}</option>)}
                  </Select>
                </FormControl>
                <Text fontSize="sm" color="gray.600">試験提供中です。単語と意味だけで学習できます。初回の読み込みには通信が必要です。</Text>
              </>}
              <FormControl>
                <FormLabel htmlFor="custom-json">カスタムモードを追加</FormLabel>
                <Input id="custom-json" type="file" accept=".json,application/json" p={1} isDisabled={busy}
                  onChange={async (event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (!file) return
                    setBusy(true)
                    setError('')
                    try {
                      const next = importDeck(await file.text(), file.name)
                      setDecks(next)
                      setDraft((value) => ({ ...value, mode: 'custom:' + next.at(-1).name }))
                    } catch (err) { setError(err.message) }
                    finally { setBusy(false) }
                  }} />
                {error && <Alert status="error">{error}</Alert>}
                <Text fontSize="sm" mt={2}>選んだJSONをすぐに保存します。教材名は未指定ならファイル名になります。教材と進捗は同期されません。</Text>
                <Text as="code" fontSize="xs" overflowWrap="anywhere">{'[{"question":"日本の首都","answer":"東京"}]'}</Text>
                {draft.mode.startsWith('custom:') && <Text role="status" overflowWrap="anywhere">選択中　{draft.mode.slice(7)}</Text>}
              </FormControl>
              <BrowserSyncSettings />
              <AdminSettings />
            </Stack>
          </ModalBody>
          <ModalFooter gap={3}>
            <Button variant="ghost" onClick={() => setIsOpen(false)}>キャンセル</Button>
            <Button isDisabled={busy} colorScheme="teal" onClick={() => {
              const deck = decks.find(({ name }) => draft.mode === 'custom:' + name)
              saveActiveDeck(deck)
              setActive(deck)
              if (!deck) {
                saveStudySettings(draft)
                setRestoreOnly(false)
                setSettings(draft)
              }
              setIsOpen(false)
            }}>変更する</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  )
}
