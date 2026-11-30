import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

vi.hoisted(() => {
  process.env.DEFAULT_MODEL = 'gpt-5-mini'
})

vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
vi.mock('../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))
vi.mock('../common/NotificationBanner', () => ({ default: () => null }))
vi.mock('./ChatBox', () => ({ ChatBox: () => <div data-testid="chat-box" /> }))
vi.mock('./ChatConsole', () => ({ default: () => <div data-testid="chat-console" /> }))
vi.mock('../MyFiles/MyFilesButton', () => ({ default: () => null }))
vi.mock('../MyFiles/MyFilesStoreContext', () => ({ useMyFilesStore: () => null }))
vi.mock('../Footer', () => ({ default: () => null }))
vi.mock('./PromptModalV2', () => ({ default: () => null }))
vi.mock('./TemplateModal', () => ({ default: () => null }))
vi.mock('../Rag/RagModal', () => ({ default: () => null }))

// The hooks return what the test set in `state`, the same objects on every render (ChatV2 copies some into state).
const state = vi.hoisted(() => ({
  course: { data: undefined, isLoading: false, error: null, isFetching: false, refetch: () => {} } as Record<string, unknown>,
  userStatus: { userStatus: { usage: 0, limit: 100, mode: 'tokens' }, isLoading: false, refetch: () => {} } as Record<string, unknown>,
  courseIds: [] as (string | undefined)[],
  statusIds: [] as (string | undefined)[],
}))
vi.mock('../../hooks/useCourse', () => ({
  default: (courseId?: string) => {
    state.courseIds.push(courseId)
    return state.course
  },
}))
vi.mock('../../hooks/useUserStatus', () => ({
  default: (courseId?: string) => {
    state.statusIds.push(courseId)
    return state.userStatus
  },
}))
vi.mock('../../hooks/useCurrentUser', () => {
  const result = { user: { id: 'user-1', isAdmin: false, email: 'student@example.com', preferences: {} }, isLoading: false }
  return { default: () => result }
})
vi.mock('../../hooks/useUniversityPrompts', () => {
  const result = { groups: [], isPending: false, isError: false }
  return { default: () => result }
})
vi.mock('../../hooks/useUserCourses', () => {
  const result = { courses: [] }
  return { default: () => result }
})

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { FREE_MODEL } from '../../../config'
import en from '../../locales/en.json'
import { AnalyticsProvider } from '../../stores/analytics'
import { conversationStore } from '../../util/conversations/conversationStore'
import { trackFeatureEvent } from '../../util/featureEvents'
import { ChatV2 } from './ChatV2'
// Loaded lazily by the views: loaded here, so that it is there in time also when the whole suite runs
import './Conversation'
import type { ClientChatMessage } from './messages'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common', interpolation: { escapeValue: false } })
})

afterEach(() => {
  cleanup()
  vi.mocked(trackFeatureEvent).mockClear()
})

const COURSE = 'course-ended'

const course = (extra: Record<string, unknown> = {}) => ({
  id: 'ci-1',
  courseId: COURSE,
  name: { en: 'Ended course', fi: 'Ended course', sv: 'Ended course' },
  activityPeriod: { startDate: '2025-01-01', endDate: '2025-02-01' },
  prompts: [],
  accessLevel: 'STUDENT',
  status: 'ACTIVATED',
  ...extra,
})

const quizMessage: ClientChatMessage = {
  role: 'assistant',
  parts: [
    {
      type: 'tool',
      callId: 'quiz_1',
      name: 'present_quiz',
      input: {
        question: 'Which is prime?',
        options: [
          { id: 'a', text: '4' },
          { id: 'b', text: '7' },
        ],
        multiSelect: false,
        correct: ['b'],
        explanation: 'Seven.',
      },
      status: 'ok',
      result: { correct: ['b'], explanation: 'Seven.' },
    },
  ],
  generationInfo: { model: 'gpt-5.1', promptInfo: { type: 'custom', systemMessage: '' } },
}

const seed = (courseId = COURSE, model = 'gpt-5.1') => {
  const { id } = conversationStore.create({ courseId, courseName: 'Stored name', model, promptId: 'course-prompt', promptName: 'Course prompt' })
  conversationStore.saveMessages(id, [{ role: 'user', content: 'What is prime?' }, quizMessage])
  conversationStore.updateMeta(id, { title: 'Primes' })
  return id
}

const Location = () => {
  const location = useLocation()
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>
}

const renderAt = (url: string) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { queryFn: async () => [], retry: false } } })
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <AnalyticsProvider>
          <MemoryRouter initialEntries={[url]}>
            <Location />
            <Routes>
              <Route path="/general" element={<div data-testid="general-chat" />} />
              <Route path="/:courseId/*" element={<ChatV2 />} />
            </Routes>
          </MemoryRouter>
        </AnalyticsProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

const location = () => screen.getByTestId('location').textContent

const noAccess = () => {
  state.course = { data: undefined, isLoading: false, isFetching: false, refetch: () => {}, error: { response: { status: 403 } } }
}

const closed = () => {
  state.course = { data: course({ accessLevel: 'STUDENT_CLOSED', status: 'EXPIRED' }), isLoading: false, isFetching: false, refetch: () => {}, error: null }
}

beforeEach(() => {
  state.course = { data: course(), isLoading: false, isFetching: false, refetch: () => {}, error: null }
  state.userStatus = { userStatus: { usage: 0, limit: 100, mode: 'tokens' }, isLoading: false, refetch: () => {} }
  state.courseIds = []
  state.statusIds = []
})

const expectReadOnly = async (id: string, reason: string) => {
  const view = await screen.findByTestId('read-only-conversation')
  expect(within(view).getByRole('heading', { level: 1 }).textContent).toBe('Primes')
  expect(screen.getByTestId('read-only-reason').textContent).toContain(reason)
  expect(screen.getByTestId('read-only-model').textContent).toBe('Model: GPT-5.1')
  expect((await screen.findByTestId('user-message', {}, { timeout: 5000 })).textContent).toContain('What is prime?')
  // The quiz of the last message cannot be answered
  expect(screen.getByTestId('quiz-card').getAttribute('data-quiz-state')).toBe('closed')
  expect(screen.queryAllByRole('radio').every((radio) => (radio as HTMLInputElement).disabled)).toBe(true)
  // No chat box, but the sidebar with the conversation list, and email and download
  expect(screen.queryByTestId('chat-box')).toBeNull()
  expect(screen.queryByTestId('chat-console')).toBeNull()
  const list = screen.getByTestId('conversation-list')
  expect(within(list).getByTestId('conversation-row').getAttribute('data-conversation-id')).toBe(id)
  expect(within(view).getByTestId('email-button')).toBeTruthy()
  expect(within(view).getByTestId('download-button')).toBeTruthy()
  expect(location()).toBe(`/${COURSE}?conversation=${id}`)
}

describe('ChatV2 for a course without access (403)', () => {
  test('without ?conversation= redirects to the general chat', async () => {
    noAccess()
    // Also when the conversation is the one remembered in the course
    conversationStore.setActive(COURSE, seed())
    renderAt(`/${COURSE}`)
    await screen.findByTestId('general-chat')
    expect(location()).toBe('/general')
  })

  test('with ?conversation= of a conversation in this browser shows it read-only', async () => {
    noAccess()
    const id = seed()
    renderAt(`/${COURSE}?conversation=${id}`)
    await expectReadOnly(id, 'You no longer have access to this course chat.')
    // Nothing about the conversation was changed
    expect(conversationStore.get(id)).toMatchObject({ model: 'gpt-5.1', promptId: 'course-prompt' })
  })

  test('with ?conversation= that is not in this browser redirects as before', async () => {
    noAccess()
    renderAt(`/${COURSE}?conversation=00000000-0000-4000-8000-000000000000`)
    await screen.findByTestId('general-chat')
  })
})

test('a course that is gone (404) shows its conversation read-only', async () => {
  state.course = { data: undefined, isLoading: false, isFetching: false, refetch: () => {}, error: { response: { status: 404 } } }
  const id = seed()
  renderAt(`/${COURSE}?conversation=${id}`)
  await expectReadOnly(id, 'This course chat no longer exists.')
  expect(screen.getByTestId('read-only-conversation').textContent).toContain('Stored name')
})

describe('ChatV2 for a closed course (STUDENT_CLOSED, not activated)', () => {
  test('without ?conversation= shows why the chat is closed', async () => {
    closed()
    // Also when the conversation is the one remembered in the course
    conversationStore.setActive(COURSE, seed())
    renderAt(`/${COURSE}`)
    await screen.findByTestId('chat-expired-view')
    // The remembered conversation is not put in the URL (which would open it read-only)
    await act(async () => {})
    expect(location()).toBe(`/${COURSE}`)
    expect(screen.queryByTestId('read-only-conversation')).toBeNull()
  })

  test('with ?conversation= shows it read-only, keeps its prompt, and deleting it goes to a new general chat', async () => {
    closed()
    const id = seed()
    renderAt(`/${COURSE}?conversation=${id}`)
    await expectReadOnly(id, 'This course chat has closed.')
    expect(screen.queryByTestId('chat-expired-view')).toBeNull()
    // The course hides its prompts from a closed course's students: the conversation keeps its prompt
    expect(conversationStore.get(id)).toMatchObject({ model: 'gpt-5.1', promptId: 'course-prompt' })

    // Opening it by URL is not an `opened` event
    expect(trackFeatureEvent).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('read-only-delete'))
    fireEvent.click(await screen.findByTestId('conversation-delete-confirm'))
    await screen.findByTestId('general-chat')
    expect(location()).toBe('/general?new')
    await waitFor(() => expect(conversationStore.get(id)).toBeUndefined())
    await waitFor(() => expect(vi.mocked(trackFeatureEvent).mock.calls).toEqual([[{ feature: 'conversation_history', action: 'deleted' }]]))
  })
})

describe('ChatV2 opening a conversation of a course', () => {
  test("uses that course's status: at its usage limit a paid model switches to the free one", async () => {
    state.course = { data: course({ courseId: 'course-b' }), isLoading: false, isFetching: false, refetch: () => {}, error: null }
    state.userStatus = { userStatus: { usage: 100, limit: 100, mode: 'tokens' }, isLoading: false, refetch: () => {} }
    const id = seed('course-b', 'gpt-5.1')
    await act(async () => {
      renderAt(`/course-b?conversation=${id}`)
    })
    await screen.findByTestId('chat-box')
    expect(screen.queryByTestId('read-only-conversation')).toBeNull()
    expect(state.courseIds).toContain('course-b')
    expect(state.statusIds.every((courseId) => courseId === 'course-b')).toBe(true)
    await waitFor(() => expect(conversationStore.get(id)?.model).toBe(FREE_MODEL))
  })
})
