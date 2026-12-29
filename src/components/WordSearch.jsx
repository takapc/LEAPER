import { useState } from 'react'
import {
  Box,
  Button,
  FormControl,
  FormLabel,
  Input,
  InputGroup,
  InputRightElement,
  Text,
  VStack,
} from '@chakra-ui/react'
import { CloseIcon, SearchIcon } from '@chakra-ui/icons'
import { searchEnglishWords, searchWords } from '../utils/quizLogic'

export function WordSearch({ custom, words, onSelectWord, onShogi, searchLabel, searchExample, language = 'en' }) {
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const isJapanese = language === 'ja'
  const label = isJapanese ? '古文単語を検索' : '英単語を検索'
  const results = isJapanese ? searchWords(words, query, language) : searchEnglishWords(words, query)

  const handleSelect = (word) => {
    onSelectWord(word)
    setQuery(word.word)
    setIsOpen(false)
  }

  const handleClear = () => {
    setQuery('')
    setIsOpen(false)
  }

  return (
    <Box position="relative" w="full" maxW="520px" mx="auto" zIndex={2}>
      <FormControl as="form" onSubmit={(event) => {
        event.preventDefault()
        if (query.trim().toLowerCase() === '/shogi') {
          handleClear()
          onShogi()
        }
      }}>
        <FormLabel htmlFor="word-search" fontSize="sm" mb={1}>{searchLabel ?? label}</FormLabel>
        <InputGroup>
          <Input
            id="word-search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setIsOpen(true)
            }}
            onFocus={() => setIsOpen(true)}
            placeholder={searchExample ?? (isJapanese ? '例: たまふ' : '例: agree')}
            bg="white"
            autoComplete="off"
            enterKeyHint="go"
          />
          <InputRightElement>
            {query ? (
              <Button
                onClick={handleClear}
                variant="ghost"
                size="sm"
                aria-label="検索をクリア"
              >
                <CloseIcon boxSize={2.5} />
              </Button>
            ) : (
              <SearchIcon color="gray.400" />
            )}
          </InputRightElement>
        </InputGroup>
      </FormControl>

      {isOpen && query.trim() && (
        <Box
          position="absolute"
          top="full"
          mt={1}
          w="full"
          bg="white"
          borderWidth="1px"
          borderRadius="md"
          boxShadow="lg"
          maxH="320px"
          overflowY="auto"
          role="listbox"
        >
          {results.length > 0 ? (
            <VStack spacing={0} align="stretch">
              {results.map((word) => (
                <Button
                  key={word.id}
                  onClick={() => handleSelect(word)}
                  variant="ghost"
                  borderRadius={0}
                  h="auto"
                  py={3}
                  px={4}
                  justifyContent="space-between"
                  role="option"
                >
                  <Text whiteSpace="normal" textAlign="left" fontWeight="bold" overflowWrap="anywhere">{word.word}</Text>
                  <Text fontSize="xs" color="gray.500">No. {word.id}</Text>
                </Button>
              ))}
            </VStack>
          ) : (
            <Text p={4} fontSize="sm" color="gray.500">
              {custom ? '一致する問題がありません' : isJapanese ? '一致する古文単語がありません' : '一致する英単語がありません'}
            </Text>
          )}
        </Box>
      )}
    </Box>
  )
}
