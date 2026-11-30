import { describe, expect, test, vi, beforeAll, afterEach } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string(), DEFAULT_MODEL: 'gpt-5-mini' }))
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
// No OPFS: a full localStorage is reported right away instead of being relieved by moving conversations to OPFS
vi.mock('../../util/conversations/coldStorage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../util/conversations/coldStorage')>()),
  defaultColdStorage: () => null,
}))

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import en from '../../locales/en.json'
import { GlobalSettingsProvider } from '../../contexts/GlobalSettingsContext'
import { conversationStore } from '../../util/conversations/conversationStore'
import { trackFeatureEvent } from '../../util/featureEvents'
import ConversationStorageWarning from './ConversationStorageWarning'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common', interpolation: { escapeValue: false } })
})

afterEach(cleanup)

/** Runs `fn` with a localStorage whose writes fail with a QuotaExceededError. */
const withFullStorage = <T,>(fn: () => T): T => {
  const realStorage = globalThis.localStorage
  const full = {
    getItem: (key: string) => realStorage.getItem(key),
    removeItem: (key: string) => realStorage.removeItem(key),
    key: (index: number) => realStorage.key(index),
    get length() {
      return realStorage.length
    },
    setItem: () => {
      throw new DOMException('full', 'QuotaExceededError')
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: full, configurable: true, writable: true })
  try {
    return fn()
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: realStorage, configurable: true, writable: true })
  }
}

describe('ConversationStorageWarning', () => {
  // The once-per-page-load flag is module state, so this test covers both showings in one render.
  test('shows while the storage is full, opens the settings, and clears once a save succeeds', () => {
    const openSettings = vi.fn()
    render(
      <I18nextProvider i18n={i18n}>
        <GlobalSettingsProvider value={{ openSettings }}>
          <ConversationStorageWarning />
        </GlobalSettingsProvider>
      </I18nextProvider>,
    )
    expect(screen.queryByTestId('conversation-storage-full')).toBeNull()

    const { id } = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini' })
    act(() => {
      expect(withFullStorage(() => conversationStore.saveMessages(id, [{ role: 'user', content: 'Hello' }]))).toBe('storage_full')
    })

    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'conversation_history', action: 'storage_full' }]])
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Storage is full, this conversation is not being saved.')
    fireEvent.click(screen.getByRole('button', { name: 'Manage conversations' }))
    expect(openSettings).toHaveBeenCalledWith('conversations')

    act(() => {
      expect(conversationStore.saveMessages(id, [{ role: 'user', content: 'Hello again' }])).toBe('saved')
    })
    expect(screen.queryByTestId('conversation-storage-full')).toBeNull()

    // A second full storage in the same page load shows the warning again but is not recorded again
    act(() => {
      expect(withFullStorage(() => conversationStore.saveMessages(id, [{ role: 'user', content: 'Hello once more' }]))).toBe('storage_full')
    })
    expect(screen.getByTestId('conversation-storage-full')).toBeTruthy()
    expect(vi.mocked(trackFeatureEvent)).toHaveBeenCalledTimes(1)
  })
})
