import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
// This is only included in bundle in development
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'

import Router from './Router'
import initializeI18n from './util/i18n'
import queryClient from './util/queryClient'
import { inCI, inDevelopment, inStaging } from '../config'
import { setupWindowMessageListeners } from './util/windowMessages'
import safeLocalStorage from './util/safeLocalStorage'
import { migrateLegacyConversationsOnAppStart } from './util/conversations/migrateLegacyConversations'
import { conversationStore } from './util/conversations/conversationStore'

setupWindowMessageListeners()

const vitePreloadErrorEvent = ['vite', 'preloadError'].join(':') // split to avoid translation key regex false positive
window.addEventListener(vitePreloadErrorEvent, () => {
  window.location.reload()
})

const ReactQueryDevtoolsProduction = inDevelopment
  ? ReactQueryDevtools
  : React.lazy(() =>
      import('@tanstack/react-query-devtools/build/modern/production.js').then((d) => ({
        default: d.ReactQueryDevtools,
      })),
    )

if (!inDevelopment && !inStaging && !inCI) {
  console.log('Initializing Sentry...')
  import('./util/sentry').then((module) => {
    module.initializeSentry()
  })
}

initializeI18n()

// Before anything renders, so the chat reads the conversation store only after the old conversations are in it.
// Then, in the background, conversations beyond the localStorage limit move to OPFS (also the migrated ones).
if (migrateLegacyConversationsOnAppStart(window.location.search) !== 'embedded') void conversationStore.maintainTiers()

const Main = () => {
  const [showDevtools, setShowDevtools] = React.useState(false)

  React.useEffect(() => {
    // @ts-expect-error
    window.toggleDevtools = () => setShowDevtools((old) => !old)
    if (inDevelopment) {
      setShowDevtools(true)
    }

    const adminLoggedInAs = safeLocalStorage.getItem('adminLoggedInAs')
    if (adminLoggedInAs) {
      console.log(`%cLogged in as ${adminLoggedInAs}`, 'color: orange')
    }
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <Router />
      {showDevtools && (
        <React.Suspense fallback={null}>
          <ReactQueryDevtoolsProduction buttonPosition="bottom-left" />
        </React.Suspense>
      )}
    </QueryClientProvider>
  )
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Main />
  </React.StrictMode>,
)

// Console log vite environment variables

console.log('Vite environment variables', import.meta.env)
