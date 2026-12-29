import React from 'react'
import ReactDOM from 'react-dom/client'
import { ChakraProvider } from '@chakra-ui/react'
import { Analytics } from '@vercel/analytics/react'
import App from './StudyApp'
import { startGlobalQuizSync } from './utils/globalQuizCount'

// Restore the previous session before the first draw. Mode changes share one timer.
const stopGlobalQuizSync = startGlobalQuizSync()
if (import.meta.hot) import.meta.hot.dispose(stopGlobalQuizSync)

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ChakraProvider>
      <App />
      <Analytics />
    </ChakraProvider>
  </React.StrictMode>,
)

