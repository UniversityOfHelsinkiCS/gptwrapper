import { describe, expect, test, vi, beforeAll, afterEach } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string(), DEFAULT_MODEL: 'gpt-5-mini' }))
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
vi.mock('../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import en from '../../locales/en.json'
import { type ConversationMeta, conversationStore, INDEX_KEY } from '../../util/conversations/conversationStore'
import { enqueueSnackbar } from '../common/Snackbar'
import { ConversationsSettings } from './ConversationsSettings'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common', interpolation: { escapeValue: false } })
})

afterEach(() => {
  cleanup()
  vi.mocked(enqueueSnackbar).mockClear()
})

const DAY = 24 * 60 * 60 * 1000

const meta = (id: string, ageDays: number): ConversationMeta => ({
  id,
  courseId: 'general',
  title: `Title ${id}`,
  titleSource: 'auto',
  createdAt: Date.now() - ageDays * DAY,
  updatedAt: Date.now() - ageDays * DAY,
  model: 'gpt-5-mini',
  attachedFolders: [],
  tier: 'hot',
})

/** Writes the index (and a body for each) the way the store does. */
const seed = (entries: ConversationMeta[]) => {
  localStorage.setItem(INDEX_KEY, JSON.stringify({ version: 1, entries, tombstones: [] }))
  for (const entry of entries) localStorage.setItem(`chat-conversation-${entry.id}`, JSON.stringify({ value: [{ role: 'user', content: 'Hi' }] }))
}

const renderSettings = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <ConversationsSettings />
    </I18nextProvider>,
  )

const ids = () => conversationStore.list().map((conversation) => conversation.id)

describe('ConversationsSettings', () => {
  test('says where the conversations are and how many there are', () => {
    seed([meta('a', 0), meta('b', 10)])
    renderSettings()

    expect(screen.getByRole('region', { name: 'Conversations' })).toBeTruthy()
    expect(screen.getByText(/stored only in this browser/)).toBeTruthy()
    expect(screen.getByTestId('conversations-settings-count').textContent).toBe('Saved conversations: 2')
  })

  test('deletes the conversations older than the picked age after a confirmation that shows the count', async () => {
    seed([meta('new', 1), meta('month', 40), meta('quarter', 100), meta('year', 400)])
    renderSettings()

    // 30 days by default
    const deleteOlder = screen.getByTestId('conversations-settings-delete-older')
    expect(deleteOlder.textContent).toBe('Delete old conversations (3)')

    // 90 days
    fireEvent.mouseDown(within(screen.getByTestId('conversations-settings-older-than')).getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: '90 days' }))
    expect(deleteOlder.textContent).toBe('Delete old conversations (2)')

    fireEvent.click(deleteOlder)
    const dialog = screen.getByRole('dialog', { name: 'Delete old conversations?' })
    expect(within(dialog).getByTestId('conversations-settings-confirm-message').textContent).toBe(
      'Conversations last used more than 90 days ago will be deleted permanently from this browser: 2 in total. If you want to keep them, download them first.',
    )

    // Cancel keeps them
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ids()).toEqual(['new', 'month', 'quarter', 'year'])

    fireEvent.click(deleteOlder)
    fireEvent.click(screen.getByTestId('conversations-settings-confirm'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ids()).toEqual(['new', 'month'])
    expect(localStorage.getItem('chat-conversation-quarter')).toBeNull()
    expect(screen.getByTestId('conversations-settings-count').textContent).toBe('Saved conversations: 2')
    expect(deleteOlder.textContent).toBe('Delete old conversations (0)')
    expect((deleteOlder as HTMLButtonElement).disabled).toBe(true)
    expect(enqueueSnackbar).toHaveBeenCalledWith('Conversations deleted: 2', { variant: 'success' })
  })

  test('deletes all conversations after a confirmation', async () => {
    seed([meta('a', 0), meta('b', 2), meta('c', 500)])
    renderSettings()

    fireEvent.click(screen.getByTestId('conversations-settings-delete-all'))
    const dialog = screen.getByRole('dialog', { name: 'Delete all conversations?' })
    expect(within(dialog).getByTestId('conversations-settings-confirm-message').textContent).toContain('3 in total')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ids()).toEqual([])
    expect(screen.getByTestId('conversations-settings-count').textContent).toBe('Saved conversations: 0')
    expect((screen.getByTestId('conversations-settings-delete-all') as HTMLButtonElement).disabled).toBe(true)
    // The focus goes to the section, as the button that opened the dialog is now disabled
    expect(document.activeElement?.textContent).toBe('Conversations')
  })
})
