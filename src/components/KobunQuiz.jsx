import { useState } from 'react'
import { Alert, AlertIcon, Box, Container, FormControl, FormLabel, Heading, Input, Text, VStack } from '@chakra-ui/react'
import App from '../App'
import { adaptKobunData, createKobunStore, KOBUN_TITLE } from '../utils/kobunData.js'

const previewData = import.meta.env.DEV
  ? import.meta.glob('../data/kobun-325.local.json', { eager: true, import: 'default' })['../data/kobun-325.local.json']
  : undefined

export function KobunQuiz({ restoreOnly = false }) {
  const [store] = useState(() => createKobunStore())
  const [{ words, source }, setData] = useState(() => {
    try {
      const saved = store.readData()
      if (saved.length || !previewData) return { words: saved, source: '端末内のJSON' }
      return { words: adaptKobunData(previewData), source: '古文単語325 復習帳' }
    } catch { return { words: [] } }
  })
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const control = <VStack align="stretch" spacing={2} w="full" textAlign="left">
    <FormControl>
      <FormLabel htmlFor="kobun-file" fontSize="sm">古文単語325のJSONを読み込む</FormLabel>
      <Input id="kobun-file" type="file" accept=".json,application/json" p={1} isDisabled={busy} onChange={async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setError('')
        setBusy(true)
        try {
          const words = store.importData(JSON.parse(await file.text()))
          setData({ words, source: '端末内のJSON' })
          setRevision((value) => value + 1)
        } catch (err) {
          setError(err instanceof SyntaxError ? 'JSONファイルの書式を確認してください。' : err.message)
        } finally { setBusy(false) }
      }} />
    </FormControl>
    <Text fontSize="xs" color="gray.600">単語データと学習履歴はこのブラウザーに保存されます。</Text>
    {error && <Alert status="error" overflowWrap="anywhere"><AlertIcon />{error}</Alert>}
  </VStack>

  if (!words.length) return <Box minH="100vh" py={{ base: 6, md: 10 }}>
    <Container maxW="container.md"><VStack spacing={6} align="stretch">
      <Heading size={{ base: 'lg', md: 'xl' }} pr={12}>{KOBUN_TITLE}</Heading>
      <Text>No. 1〜325の単語と意味が入ったJSONを読み込むと、学習を始められます。</Text>
      {control}
    </VStack></Container>
  </Box>

  return <App key={revision} restoreOnly={restoreOnly || revision > 0} dataControl={control}
    dataset={{ words, services: store, title: KOBUN_TITLE, language: 'ja', partOfSpeechLabels: {}, source }} />
}
