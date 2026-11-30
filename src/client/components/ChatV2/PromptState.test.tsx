import { afterEach, describe, expect, test, vi } from 'vitest'

vi.hoisted(() => {
  process.env.DEFAULT_MODEL = 'gpt-5-mini'
})

vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
vi.mock('../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))
vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key }
  return { useTranslation: () => translation }
})
vi.mock('../../contexts/EmbeddedContext', () => ({ useIsEmbedded: () => false }))
vi.mock('../../stores/analytics', () => {
  const dispatch = () => {}
  return { useAnalyticsDispatch: () => dispatch }
})

// The hooks return what the test set, the same objects on every render.
const state = vi.hoisted(() => ({
  course: { data: undefined, isFetching: false, refetch: () => {} } as Record<string, unknown>,
  university: { groups: [] as unknown[], isPending: false, isError: false },
}))
vi.mock('../../hooks/useCourse', () => ({ default: () => state.course }))
vi.mock('../../hooks/useUniversityPrompts', () => ({ default: () => state.university }))

import { act, cleanup, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useLayoutEffect } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { Prompt } from '../../types'
import { conversationStore } from '../../util/conversations/conversationStore'
import { enqueueSnackbar } from '../common/Snackbar'
import { PromptStateProvider, usePromptState } from './PromptState'

const prompt = (id: string, name: string, extra: Partial<Prompt> = {}) =>
  ({ id, name, type: 'PERSONAL', systemMessage: `system of ${name}`, messages: [], hidden: false, ...extra }) as unknown as Prompt

const mine = prompt('mine-1', 'Mine')
const other = prompt('mine-2', 'Other')

afterEach(() => {
  cleanup()
  state.course = { data: undefined, isFetching: false, refetch: () => {} }
  state.university = { groups: [], isPending: false, isError: false }
  vi.mocked(enqueueSnackbar).mockClear()
})

/** My prompts arrive when the test resolves them. */
const deferredMyPrompts = () => {
  let resolve!: (prompts: Prompt[]) => void
  const promise = new Promise<Prompt[]>((r) => (resolve = r))
  return { promise, resolve }
}

const renderPromptState = (url: string, conversationId: string | null, myPrompts: Promise<Prompt[]> = Promise.resolve([])) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { queryFn: () => myPrompts, retry: false } } })
  const latest: { current: ReturnType<typeof usePromptState> | null } = { current: null }
  const Probe = ({ id }: { id: string | null }) => {
    const promptState = usePromptState()
    latest.current = promptState
    useLayoutEffect(() => {
      promptState.bindConversation(id)
    }, [id])
    return null
  }
  const tree = (id: string | null) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/:courseId"
            element={
              <PromptStateProvider>
                <Probe id={id} />
              </PromptStateProvider>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  const view = render(tree(conversationId))
  return { latest, rebind: (id: string | null) => view.rerender(tree(id)) }
}

/** The last pick of a route's course (`course-<courseId>`, also `course-general` for the general chat). */
const setDefaultPrompt = (courseKey: string, value: Prompt) => localStorage.setItem(`${courseKey}-active-prompt`, JSON.stringify({ value }))

describe('PromptState bound to a conversation', () => {
  test('without a bound conversation (embedded mode) the prompt is the stored default', async () => {
    setDefaultPrompt('course-general', mine)
    const { latest } = renderPromptState('/general', null, Promise.resolve([mine]))
    expect(latest.current?.activePrompt?.id).toBe('mine-1')
    expect(latest.current?.isPromptLoading).toBe(false)
  })

  test("the prompt is the conversation's own, not the default, and a conversation without one has none", async () => {
    setDefaultPrompt('course-general', mine)
    const withOther = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini', promptId: 'mine-2', promptName: 'Other' }).id
    const without = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini' }).id

    const { latest, rebind } = renderPromptState('/general', withOther, Promise.resolve([mine, other]))
    await waitFor(() => expect(latest.current?.activePrompt?.id).toBe('mine-2'))
    expect(latest.current?.promptInfo).toEqual({ id: 'mine-2', name: 'Other', type: 'saved', systemMessage: 'system of Other' })
    expect(latest.current?.defaultPrompt?.id).toBe('mine-1')

    rebind(without)
    expect(latest.current?.activePrompt).toBeUndefined()
    expect(latest.current?.isPromptLoading).toBe(false)
    expect(latest.current?.promptInfo).toEqual({ type: 'custom', systemMessage: '' })
  })

  test('a prompt that is not the stored default is loading until the prompt lists have loaded', async () => {
    setDefaultPrompt('course-general', mine)
    const id = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini', promptId: 'mine-2', promptName: 'Other' }).id
    const myPrompts = deferredMyPrompts()

    const { latest } = renderPromptState('/general', id, myPrompts.promise)
    expect(latest.current?.activePrompt).toBeUndefined()
    expect(latest.current?.isPromptLoading).toBe(true)
    expect(latest.current?.loadingPromptName).toBe('Other')

    await act(async () => myPrompts.resolve([mine, other]))
    await waitFor(() => expect(latest.current?.activePrompt?.id).toBe('mine-2'))
    expect(latest.current?.isPromptLoading).toBe(false)
    expect(latest.current?.loadingPromptName).toBeUndefined()
  })

  test('the stored default stands in for its own conversations while the lists load', () => {
    setDefaultPrompt('course-general', mine)
    const id = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini', promptId: 'mine-1', promptName: 'Mine' }).id
    const { latest } = renderPromptState('/general', id, deferredMyPrompts().promise)
    expect(latest.current?.activePrompt?.id).toBe('mine-1')
    expect(latest.current?.isPromptLoading).toBe(false)
  })

  test('a prompt that is gone once the lists have loaded is cleared on the conversation, with a notice (general chat)', async () => {
    const id = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini', promptId: 'deleted', promptName: 'Deleted' }).id
    const { latest } = renderPromptState('/general', id, Promise.resolve([mine]))

    await waitFor(() => expect(conversationStore.get(id)?.promptId).toBeUndefined())
    expect(conversationStore.get(id)?.promptName).toBeUndefined()
    expect(enqueueSnackbar).toHaveBeenCalledWith('conversations:promptMissing', { variant: 'info' })
    expect(latest.current?.isPromptLoading).toBe(false)
  })

  test("a course prompt is loading until the course has loaded, then it is the conversation's prompt", async () => {
    const coursePrompt = prompt('course-prompt', 'Course prompt', { type: 'CHAT_INSTANCE' })
    const id = conversationStore.create({ courseId: 'course-1', model: 'gpt-5-mini', promptId: 'course-prompt', promptName: 'Course prompt' }).id
    state.course = { data: undefined, isFetching: true, refetch: () => {} }

    const { latest, rebind } = renderPromptState('/course-1', id)
    expect(latest.current?.isPromptLoading).toBe(true)

    state.course = {
      data: { courseId: 'course-1', prompts: [coursePrompt], accessLevel: 'STUDENT', status: 'ACTIVATED' },
      isFetching: false,
      refetch: () => {},
    }
    rebind(id)
    await waitFor(() => expect(latest.current?.activePrompt?.id).toBe('course-prompt'))
    expect(latest.current?.isPromptLoading).toBe(false)
    expect(conversationStore.get(id)?.promptId).toBe('course-prompt')
  })

  test('a list that fails to load keeps the prompt loading (nothing is sent without it), until the user drops it', async () => {
    const id = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini', promptId: 'uni-1', promptName: 'University prompt' }).id
    state.university = { groups: [], isPending: false, isError: true }
    const { latest } = renderPromptState('/general', id, Promise.resolve([mine]))

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(latest.current?.isPromptLoading).toBe(true)
    expect(conversationStore.get(id)?.promptId).toBe('uni-1')
    expect(enqueueSnackbar).not.toHaveBeenCalled()

    act(() => latest.current?.handleChangePrompt(undefined))
    expect(conversationStore.get(id)?.promptId).toBeUndefined()
    expect(latest.current?.isPromptLoading).toBe(false)
  })

  test('changing the prompt saves it on the open conversation and as the default, other conversations keep theirs', async () => {
    const first = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini', promptId: 'mine-1', promptName: 'Mine' }).id
    const second = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini' }).id
    const { latest, rebind } = renderPromptState('/general', second, Promise.resolve([mine, other]))

    act(() => latest.current?.handleChangePrompt(other))
    expect(conversationStore.get(second)).toMatchObject({ promptId: 'mine-2', promptName: 'Other' })
    expect(conversationStore.get(first)).toMatchObject({ promptId: 'mine-1', promptName: 'Mine' })
    expect(latest.current?.activePrompt?.id).toBe('mine-2')
    expect(latest.current?.defaultPrompt?.id).toBe('mine-2')
    await waitFor(() => expect(JSON.parse(localStorage.getItem('course-general-active-prompt') ?? '{}').value?.id).toBe('mine-2'))

    // Opening the first one shows its prompt and does not change the default
    rebind(first)
    await waitFor(() => expect(latest.current?.activePrompt?.id).toBe('mine-1'))
    expect(latest.current?.defaultPrompt?.id).toBe('mine-2')
  })
})
