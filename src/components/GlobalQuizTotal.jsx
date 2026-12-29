import { useSyncExternalStore } from 'react'
import { Text } from '@chakra-ui/react'
import { getGlobalQuizSnapshot, subscribeGlobalQuizCount } from '../utils/globalQuizCount.js'

export function GlobalQuizTotal() {
  const { count, offline, unsynced } = useSyncExternalStore(subscribeGlobalQuizCount, getGlobalQuizSnapshot)
  const value = count === null ? (offline ? '' : '集計中…') : `${count.toLocaleString()}語`
  return (
    <Text color="purple.600" fontSize="sm" fontWeight="bold">
      みんなの累計 {value}
      {offline && ' オフライン'}
      {offline && count === null && unsynced > 0 && `（未同期 ${unsynced.toLocaleString()}語）`}
    </Text>
  )
}
