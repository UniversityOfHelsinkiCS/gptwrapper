import { describe, expect, test, vi, beforeAll, afterEach } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string(), DEFAULT_MODEL: 'gpt-5-mini' }))
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
vi.mock('../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))
vi.mock('../common/accessibility/SnackbarAnnouncer', () => ({ announceToScreenReader: vi.fn() }))
// Stable references: the same object on every render
vi.mock('../../hooks/useUserCourses', () => {
  const result = {
    courses: [
      { id: 'ci-1', courseId: 'course-a', name: { en: 'Course A', fi: 'Kurssi A', sv: 'Kurs A' } },
      { id: 'ci-2', courseId: 'course-b', name: { en: 'Live name B', fi: 'Live name B', sv: 'Live name B' } },
    ],
  }
  return { default: () => result }
})

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import en from '../../locales/en.json'
import { type ConversationMeta, conversationStore, INDEX_KEY } from '../../util/conversations/conversationStore'
import { trackFeatureEvent } from '../../util/featureEvents'
import { announceToScreenReader } from '../common/accessibility/SnackbarAnnouncer'
import ConversationList, { type ConversationListProps, FILTER_ANNOUNCE_DELAY_MS } from './ConversationList'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common', interpolation: { escapeValue: false } })
})

afterEach(() => {
  cleanup()
  vi.mocked(trackFeatureEvent).mockClear()
})

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

const meta = (id: string, extra: Partial<ConversationMeta> = {}): ConversationMeta => ({
  id,
  courseId: 'course-a',
  title: `Title ${id}`,
  titleSource: 'auto',
  createdAt: Date.now(),
  updatedAt: Date.now(),
  model: 'gpt-5-mini',
  attachedFolders: [],
  tier: 'hot',
  ...extra,
})

/** Writes the index the way the store does; the store reads it again on the next `list()`. */
const seed = (entries: ConversationMeta[]) => localStorage.setItem(INDEX_KEY, JSON.stringify({ version: 1, entries, tombstones: [] }))

const Location = () => {
  const location = useLocation()
  return <div data-testid="location">{location.pathname + location.search}</div>
}

const renderList = (props: Partial<ConversationListProps> = {}, url = '/course-a') => {
  const onOpenConversationDeleted = vi.fn()
  const onPick = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/:courseId"
            element={
              <>
                <ConversationList
                  openConversationId={null}
                  streamingConversationId={null}
                  onPick={onPick}
                  onOpenConversationDeleted={onOpenConversationDeleted}
                  {...props}
                />
                <Location />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  )
  return { onOpenConversationDeleted, onPick }
}

const nav = () => screen.getByRole('navigation', { name: 'Conversations' })
const links = () => within(nav()).queryAllByRole('link')
const row = (title: string) => screen.getAllByTestId('conversation-row').find((li) => li.textContent?.includes(title))!

const openMenu = (title: string) => fireEvent.click(within(row(title)).getByRole('button', { name: `Actions for ${title}` }))

describe('ConversationList', () => {
  test('links each conversation to its course and marks the open one', () => {
    seed([meta('one'), meta('two', { courseId: 'general', updatedAt: Date.now() - HOUR })])
    const { onPick } = renderList({ openConversationId: 'two' })

    expect(links().map((link) => link.getAttribute('href'))).toEqual(['/course-a?conversation=one', '/general?conversation=two'])
    expect(links()[0].getAttribute('aria-current')).toBeNull()
    expect(links()[1].getAttribute('aria-current')).toBe('page')

    fireEvent.click(links()[0])
    expect(screen.getByTestId('location').textContent).toBe('/course-a?conversation=one')
    expect(onPick).toHaveBeenCalled()
  })

  test('records opening another conversation from the list with its tier and course, not the page load', () => {
    seed([meta('one'), meta('cold', { tier: 'cold', courseId: 'course-b', updatedAt: Date.now() - HOUR }), meta('open', { updatedAt: Date.now() - 2 * HOUR })])
    renderList({ openConversationId: 'open' })
    expect(trackFeatureEvent).not.toHaveBeenCalled()

    fireEvent.click(links()[0])
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'conversation_history', action: 'opened', tier: 'hot', crossCourse: false }]])

    // The click navigated to course-a's own conversation; the cold one is of course-b
    fireEvent.click(links()[1])
    expect(vi.mocked(trackFeatureEvent).mock.lastCall).toEqual([{ feature: 'conversation_history', action: 'opened', tier: 'cold', crossCourse: true }])

    // The already open conversation and clicks that open a new tab are not opens here
    fireEvent.click(links()[2])
    fireEvent.click(links()[0], { ctrlKey: true })
    expect(trackFeatureEvent).toHaveBeenCalledTimes(2)
  })

  test('groups the conversations by date', () => {
    const now = Date.now()
    seed([
      meta('today', { updatedAt: now }),
      meta('week', { updatedAt: now - 3 * DAY }),
      meta('month', { updatedAt: now - 20 * DAY }),
      meta('old', { updatedAt: now - 90 * DAY }),
    ])
    renderList()

    const headings = within(nav())
      .getAllByRole('heading')
      .map((heading) => heading.textContent)
    expect(headings).toEqual(['Today', 'Previous 7 days', 'Previous 30 days', 'Older'])
    expect(within(screen.getByRole('list', { name: 'Previous 30 days' })).getByRole('link').textContent).toBe('Title month')
  })

  test('shows 50 rows per group and more on Show more', () => {
    seed(Array.from({ length: 55 }, (_, i) => meta(`c${i}`, { updatedAt: Date.now() - i * 1000 })))
    renderList()
    expect(links()).toHaveLength(50)
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(links()).toHaveLength(55)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  test('shows the course of conversations from other courses: live name, then the stored name, then the id', () => {
    seed([
      meta('here'),
      meta('live', { courseId: 'course-b', courseName: 'Stored name B' }),
      meta('stored', { courseId: 'course-c', courseName: 'Stored name C' }),
      meta('bare', { courseId: 'course-d' }),
      meta('general', { courseId: 'general' }),
    ])
    renderList()

    const chip = (title: string) => within(row(title)).queryByTestId('conversation-course-chip')?.textContent ?? null
    expect(chip('Title here')).toBeNull()
    expect(chip('Title live')).toBe('Live name B')
    expect(chip('Title stored')).toBe('Stored name C')
    expect(chip('Title bare')).toBe('course-d')
    expect(chip('Title general')).toBe('General chat')
  })

  test('shows a spinner on the streaming conversation', () => {
    seed([meta('one'), meta('two')])
    renderList({ streamingConversationId: 'two' })
    expect(within(row('Title one')).queryByTestId('conversation-streaming')).toBeNull()
    expect(within(row('Title two')).getByRole('progressbar', { name: 'Answering' })).toBeTruthy()
  })

  test('the filter appears with more than 10 conversations and matches titles and course names', () => {
    seed(Array.from({ length: 10 }, (_, i) => meta(`c${i}`)))
    renderList()
    expect(screen.queryByRole('searchbox', { name: 'Filter conversations' })).toBeNull()
    cleanup()

    seed([...Array.from({ length: 10 }, (_, i) => meta(`c${i}`)), meta('physics', { courseId: 'course-b', title: 'Lab report' })])
    renderList()
    const filter = screen.getByRole('searchbox', { name: 'Filter conversations' })

    fireEvent.change(filter, { target: { value: 'lab' } })
    expect(links().map((link) => link.textContent)).toEqual(['Lab reportLive name B'])

    fireEvent.change(filter, { target: { value: 'live name' } })
    expect(links()).toHaveLength(1)

    fireEvent.change(filter, { target: { value: 'nothing like this' } })
    expect(links()).toHaveLength(0)
    expect(screen.getByText('No matching conversations')).toBeTruthy()
  })

  test('the number of matches is announced once the user stops typing in the filter', async () => {
    vi.mocked(announceToScreenReader).mockClear()
    seed([...Array.from({ length: 10 }, (_, i) => meta(`c${i}`)), meta('lab-1', { title: 'Lab report' }), meta('lab-2', { title: 'Lab notes' })])
    renderList()
    const filter = screen.getByRole('searchbox', { name: 'Filter conversations' })

    for (const value of ['l', 'la', 'lab']) fireEvent.change(filter, { target: { value } })
    await waitFor(() => expect(announceToScreenReader).toHaveBeenCalledWith('Matching conversations: 2'), { timeout: 2000 })
    expect(announceToScreenReader).toHaveBeenCalledTimes(1)

    fireEvent.change(filter, { target: { value: 'nothing like this' } })
    await waitFor(() => expect(announceToScreenReader).toHaveBeenLastCalledWith('No matching conversations'), { timeout: 2000 })

    // Clearing the filter says nothing
    fireEvent.change(filter, { target: { value: '' } })
    await new Promise((resolve) => setTimeout(resolve, FILTER_ANNOUNCE_DELAY_MS + 100))
    expect(announceToScreenReader).toHaveBeenCalledTimes(2)
  })

  test('renames a conversation from its menu', async () => {
    seed([meta('one')])
    renderList()

    openMenu('Title one')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rename conversation' })
    const input = within(dialog).getByRole('textbox', { name: 'Title' }) as HTMLInputElement
    expect(input.value).toBe('Title one')

    fireEvent.change(input, { target: { value: '  Better title ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(conversationStore.get('one')).toMatchObject({ title: 'Better title', titleSource: 'user' })
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'conversation_history', action: 'renamed' }]])
    await waitFor(() => expect(links()[0].textContent).toBe('Better title'))
  })

  test('deletes a conversation only after confirming', async () => {
    seed([meta('one'), meta('two')])
    const { onOpenConversationDeleted } = renderList({ openConversationId: 'two' })

    openMenu('Title one')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    let dialog = await screen.findByRole('dialog', { name: 'Delete conversation?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(links()).toHaveLength(2)
    expect(trackFeatureEvent).not.toHaveBeenCalled()

    openMenu('Title one')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog', { name: 'Delete conversation?' })
    expect(dialog.textContent).toContain('"Title one" will be deleted permanently')
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })))

    expect(conversationStore.get('one')).toBeUndefined()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(links().map((link) => link.textContent)).toEqual(['Title two'])
    expect(onOpenConversationDeleted).not.toHaveBeenCalled()
    expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'conversation_history', action: 'deleted' }]])
  })

  test('deleting the open conversation opens a new one first', async () => {
    seed([meta('one')])
    const onOpenConversationDeleted = vi.fn(() => {
      // The conversation still exists when the chat moves away from it
      expect(conversationStore.get('one')).toBeDefined()
    })
    renderList({ openConversationId: 'one', onOpenConversationDeleted })

    openMenu('Title one')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete conversation?' })
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })))

    expect(onOpenConversationDeleted).toHaveBeenCalledTimes(1)
    expect(conversationStore.get('one')).toBeUndefined()
    expect(screen.getByText('No conversations yet')).toBeTruthy()
  })
})
