import { useEffect, useRef, useState } from 'react'
import { Badge, Box, Button, IconButton, FormControl, FormLabel, HStack, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay, Radio, RadioGroup, Select, Stack, Text, useColorModeValue } from '@chakra-ui/react'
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
      setDraft(event.detail.settings.study)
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
          setDraft(settings)
          setIsOpen(true)
        }}
      />
      {quiz}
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
              <BrowserSyncSettings />
              <AdminSettings />
            </Stack>
          </ModalBody>
          <ModalFooter gap={3}>
            <Button variant="ghost" onClick={() => setIsOpen(false)}>キャンセル</Button>
            <Button colorScheme="teal" onClick={() => {
              saveStudySettings(draft)
              setRestoreOnly(false)
              setSettings(draft)
              setIsOpen(false)
            }}>変更する</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  )
}
