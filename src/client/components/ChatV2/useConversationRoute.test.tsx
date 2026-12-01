import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string(), DEFAULT_MODEL: 'gpt-5-mini' }))
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))
vi.mock('../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))

import { act, renderHook, waitFor } from '@testing-library/react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import type { ChatEvent } from '@shared/agentChat'
import { conversationStore, INDEX_KEY } from '../../util/conversations/conversationStore'
import { enqueueSnackbar } from '../common/Snackbar'
import type { ClientChatMessage } from './messages'
import { useChatStream, type StreamAbortHandle } from './useChatStream'
import { conversationSearch, useConversationRoute } from './useConversationRoute'

const user = (content: string): ClientChatMessage => ({ role: 'user', content })
const assistant = (text: string): ClientChatMessage => ({ role: 'assistant', parts: [{ type: 'text', text }] })

const saved = (courseId: string, messages: ClientChatMessage[]) => {
  const { id } = conversationStore.create({ courseId, model: 'gpt-5-mini' })
  conversationStore.saveMessages(id, messages)
  return id
}

const newConversation = () => ({ model: 'gpt-5-mini' })

const routerAt =
  (url: string) =>
  ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>

/** The route hook with the router's location and navigate, for the tests to look at and drive. */
const renderRoute = (url: string, { courseId = 'general', courseName }: { courseId?: string; courseName?: string } = {}) =>
  renderHook(
    () => {
      const route = useConversationRoute({ enabled: true, courseId, courseName, newConversation, followExternalChanges: true })
      return { ...route, location: useLocation(), navigate: useNavigate(), navigationType: useNavigationType() }
    },
    { wrapper: routerAt(url) },
  )

describe('useConversationRoute', () => {
  test('?conversation=<id> opens that conversation', () => {
    const id = saved('general', [user('Hello')])
    const { result } = renderRoute(`/general?conversation=${id}`)
    expect(result.current.conversationId).toBe(id)
    expect(result.current.messages).toEqual([user('Hello')])
  })

  test('a bare URL reopens the conversation last open in the course', () => {
    const id = saved('course-1', [user('Hello')])
    conversationStore.setActive('course-1', id)
    const { result } = renderRoute('/course-1', { courseId: 'course-1' })
    expect(result.current.conversationId).toBe(id)
    // ...and puts it in the URL
    expect(result.current.location.search).toBe(`?conversation=${id}`)
  })

  test('while the course cannot be used (remember: false) the open conversation is not remembered nor put in the URL', () => {
    const id = saved('course-1', [user('Hello')])
    conversationStore.setActive('course-1', id)
    const { result, rerender } = renderHook(
      ({ remember }) => {
        const route = useConversationRoute({ enabled: true, courseId: 'course-1', newConversation, followExternalChanges: true, remember })
        return { ...route, location: useLocation() }
      },
      { wrapper: routerAt('/course-1'), initialProps: { remember: false } },
    )
    expect(result.current.conversationId).toBe(id)
    expect(result.current.location.search).toBe('')

    const other = saved('course-1', [user('Other')])
    const { result: opened } = renderHook(
      () => {
        const route = useConversationRoute({ enabled: true, courseId: 'course-1', newConversation, followExternalChanges: true, remember: false })
        return route
      },
      { wrapper: routerAt(`/course-1?conversation=${other}`) },
    )
    expect(opened.current.conversationId).toBe(other)
    expect(conversationStore.getActive('course-1')).toBe(id)

    // Once the course can be used, it is
    rerender({ remember: true })
    expect(result.current.location.search).toBe(`?conversation=${id}`)
  })

  test('a bare URL without a remembered conversation and ?new open a new, empty one', () => {
    const id = saved('general', [user('Hello')])
    conversationStore.setActive('general', id)

    const { result } = renderRoute('/general?new')
    expect(result.current.conversationId).not.toBe(id)
    expect(result.current.messages).toEqual([])
    expect(conversationStore.list().map((entry) => entry.id)).toEqual([id])

    const { result: bare } = renderRoute('/course-2', { courseId: 'course-2' })
    expect(bare.current.messages).toEqual([])
    expect(bare.current.location.search).toBe('')
  })

  test('an unknown ?conversation=<id> opens a new conversation, says it is not on this device once and puts ?new in the URL', () => {
    vi.mocked(enqueueSnackbar).mockClear()
    const { result } = renderRoute('/general?conversation=elsewhere&lang=fi')
    const id = result.current.conversationId!
    expect(result.current.messages).toEqual([])
    expect(conversationStore.get(id)?.courseId).toBe('general')
    expect(enqueueSnackbar).toHaveBeenCalledWith('conversations:notFound', expect.anything())
    // The bad id leaves the URL (replace), the new conversation stays open
    expect(result.current.location.search).toBe('?new&lang=fi')
    expect(result.current.navigationType).toBe('REPLACE')
    expect(result.current.conversationId).toBe(id)

    act(() => result.current.setMessages([user('First')]))
    expect(result.current.location.search).toBe(`?conversation=${id}&lang=fi`)
    expect(result.current.conversationId).toBe(id)
    expect(enqueueSnackbar).toHaveBeenCalledTimes(1)
  })

  test('an unknown ?conversation=<id> stays in the URL while the course cannot be used (remember: false)', () => {
    const { result } = renderHook(
      () => {
        const route = useConversationRoute({ enabled: true, courseId: 'course-1', newConversation, followExternalChanges: true, remember: false })
        return { ...route, location: useLocation() }
      },
      { wrapper: routerAt('/course-1?conversation=elsewhere') },
    )
    expect(result.current.messages).toEqual([])
    expect(result.current.location.search).toBe('?conversation=elsewhere')
  })

  test('a conversation in OPFS that cannot be read says so and opens a new conversation in its place (replace)', async () => {
    vi.mocked(enqueueSnackbar).mockClear()
    // A cold conversation whose file cannot be read (this test environment has no OPFS)
    const entry = {
      id: 'cold-1',
      courseId: 'general',
      title: 'Cold',
      titleSource: 'user',
      createdAt: 1,
      updatedAt: 1,
      model: 'gpt-5-mini',
      attachedFolders: [],
      tier: 'cold',
    }
    localStorage.setItem(INDEX_KEY, JSON.stringify({ version: 1, entries: [entry], tombstones: [] }))

    const { result } = renderRoute('/general?conversation=cold-1')
    expect(result.current.conversationId).toBe('cold-1')
    expect(result.current.loading).toBe(true)

    await waitFor(() => expect(result.current.location.search).toBe('?new'))
    expect(enqueueSnackbar).toHaveBeenCalledWith('conversations:openFailed', { variant: 'error' })
    expect(enqueueSnackbar).toHaveBeenCalledTimes(1)
    expect(result.current.navigationType).toBe('REPLACE')
    expect(result.current.conversationId).not.toBe('cold-1')
    expect(result.current.loading).toBe(false)
    expect(result.current.messages).toEqual([])
    // The conversation is kept, Back tries it again
    expect(conversationStore.get('cold-1')?.tier).toBe('cold')
  })

  test('the first message saves the conversation, remembers it and puts it in the URL (replace)', () => {
    const { result } = renderRoute('/course-1?new', { courseId: 'course-1', courseName: 'Course one' })
    const id = result.current.conversationId!

    act(() => result.current.setMessages([user('First')]))

    expect(conversationStore.list().map((entry) => entry.id)).toEqual([id])
    expect(conversationStore.get(id)?.courseName).toBe('Course one')
    expect(conversationStore.getActive('course-1')).toBe(id)
    expect(result.current.location.search).toBe(`?conversation=${id}`)
    expect(result.current.navigationType).toBe('REPLACE')
    expect(result.current.conversationId).toBe(id)
  })

  test('startNewConversation opens an empty conversation and keeps the previous one', () => {
    const id = saved('general', [user('Hello')])
    const { result } = renderRoute(`/general?conversation=${id}`)

    act(() => result.current.startNewConversation())

    expect(result.current.location.search).toBe('?new')
    expect(result.current.conversationId).not.toBe(id)
    expect(result.current.messages).toEqual([])
    expect(conversationStore.readHotMessages(id)).toEqual([user('Hello')])

    // Clicking it again on the empty conversation adds nothing
    const draft = result.current.conversationId
    act(() => result.current.startNewConversation())
    expect(result.current.conversationId).toBe(draft)
  })

  test('dropping the query (the prompt dialog) keeps the open conversation', () => {
    const remembered = saved('general', [user('Older')])
    conversationStore.setActive('general', remembered)
    const { result } = renderRoute('/general?new')
    const draft = result.current.conversationId

    act(() => result.current.navigate('/general/prompts'))
    act(() => result.current.navigate('/general'))

    expect(result.current.conversationId).toBe(draft)
  })

  test('switching by the URL loads the other conversation', () => {
    const first = saved('general', [user('First')])
    const second = saved('general', [user('Second')])
    const { result } = renderRoute(`/general?conversation=${first}`)

    act(() => result.current.navigate({ search: conversationSearch(new URLSearchParams(), { conversation: second }) }))

    expect(result.current.conversationId).toBe(second)
    expect(result.current.messages).toEqual([user('Second')])
  })

  test('a conversation of another course opens in its own course', () => {
    const id = saved('course-1', [user('Hello')])
    const { result } = renderRoute(`/general?conversation=${id}`)
    expect(result.current.location.pathname).toBe('/course-1')
    expect(result.current.location.search).toBe(`?conversation=${id}`)
  })

  test('the open conversation deleted elsewhere (bulk delete in the settings) opens a new conversation in its place', async () => {
    const id = saved('general', [user('Hello')])
    const { result } = renderRoute(`/general?conversation=${id}`)
    expect(result.current.conversationId).toBe(id)

    await act(() => conversationStore.deleteMany([id]))

    expect(result.current.location.search).toBe('?new')
    expect(result.current.navigationType).toBe('REPLACE')
    expect(result.current.conversationId).not.toBe(id)
    expect(result.current.messages).toEqual([])
    expect(conversationStore.list()).toEqual([])
  })

  test('a course conversation deleted elsewhere opens a new conversation in the general chat in its place', async () => {
    const id = saved('course-1', [user('Hello')])
    const { result } = renderRoute(`/course-1?conversation=${id}`, { courseId: 'course-1' })
    expect(result.current.conversationId).toBe(id)

    await act(() => conversationStore.deleteMany([id]))

    expect(result.current.location.pathname).toBe('/general')
    expect(result.current.location.search).toBe('?new')
    expect(result.current.navigationType).toBe('REPLACE')
  })

  test('does nothing when disabled (embedded mode)', () => {
    const { result } = renderHook(() => useConversationRoute({ enabled: false, courseId: 'general', newConversation, followExternalChanges: true }), {
      wrapper: routerAt('/general?embedded=true'),
    })
    expect(result.current.conversationId).toBeNull()
    expect(result.current.messages).toEqual([])
  })
})

/** Events the test pushes one by one. An abort makes it throw like the transports do, after the events already received. */
const controllableEvents = (signal: AbortSignal) => {
  const queue: ChatEvent[] = []
  let wake: (() => void) | null = null
  let ended = false
  signal.addEventListener('abort', () => wake?.())
  const events: AsyncIterable<ChatEvent> = {
    async *[Symbol.asyncIterator]() {
      for (;;) {
        const event = queue.shift()
        if (event) yield event
        else if (signal.aborted) throw new DOMException('aborted', 'AbortError')
        else if (ended) return
        else await new Promise<void>((resolve) => (wake = resolve))
      }
    },
  }
  return {
    events,
    push: (event: ChatEvent) => {
      queue.push(event)
      wake?.()
    },
    end: () => {
      ended = true
      wake?.()
    },
  }
}

const text = (value: string): ChatEvent => ({ type: 'text.delta', path: [], text: value })

const generationInfo = { model: 'gpt-5-mini' as const, promptInfo: { type: 'custom' as const, systemMessage: '' } }

/**
 * The wiring of `ChatV2`: the stream hands its answer to the `setMessages` of the render that sent the message, and
 * opening another conversation detaches the stream.
 */
const renderChat = (url: string) => {
  const onText = vi.fn()
  const hook = renderHook(
    () => {
      const stream = useChatStream({
        onComplete: ({ message }) => setMessages((prev) => prev.concat(message)),
        onError: vi.fn(),
        onText,
      })
      const route = useConversationRoute({
        enabled: true,
        courseId: 'general',
        newConversation,
        followExternalChanges: !stream.isStreaming,
      })
      const { conversationId, setMessages } = route

      const shown = useRef(conversationId)
      useLayoutEffect(() => {
        if (shown.current === conversationId) return
        shown.current = conversationId
        stream.detachStream()
      }, [conversationId])

      const send = (message: string) => {
        const controller = new AbortController() as StreamAbortHandle
        const run = controllableEvents(controller.signal)
        stream.streamControllerRef.current = controller
        setMessages((prev) => prev.concat(user(message)))
        stream.setIsStreaming(true)
        const done = stream.processStream(run.events, generationInfo, undefined, controller)
        return { ...run, done }
      }

      return { ...route, ...stream, send, location: useLocation(), navigate: useNavigate() }
    },
    { wrapper: routerAt(url) },
  )
  return { ...hook, onText }
}

describe('streaming while switching conversations', () => {
  test('the answer so far and late events land in the conversation the message was sent in, never in the opened one', async () => {
    const { result, onText } = renderChat('/general?new')
    const original = result.current.conversationId!

    let run!: ReturnType<typeof result.current.send>
    act(() => {
      run = result.current.send('Question')
    })
    await act(async () => run.push(text('Hello')))
    expect(result.current.streamingParts).toEqual([{ type: 'text', text: 'Hello' }])
    expect(result.current.location.search).toBe(`?conversation=${original}`)

    // New conversation while streaming; an event already on its way arrives after the switch.
    act(() => {
      result.current.startNewConversation()
      run.push(text(' world'))
    })
    const opened = result.current.conversationId
    expect(opened).not.toBe(original)
    expect(result.current.isStreaming).toBe(false)
    expect(result.current.streamingParts).toEqual([])
    const textCalls = onText.mock.calls.length

    await act(() => run.done)

    expect(conversationStore.readHotMessages(original)).toEqual([user('Question'), { ...assistant('Hello world'), error: undefined, generationInfo }])
    expect(result.current.messages).toEqual([])
    expect(conversationStore.readHotMessages(opened!)).toEqual([])
    expect(result.current.streamingParts).toEqual([])
    expect(onText).toHaveBeenCalledTimes(textCalls)
  })

  test('a run that finishes after a switch to an existing conversation does not touch it', async () => {
    const other = saved('general', [user('Other'), assistant('Other answer')])
    const { result } = renderChat('/general?new')
    const original = result.current.conversationId!

    let run!: ReturnType<typeof result.current.send>
    act(() => {
      run = result.current.send('Question')
    })
    await act(async () => run.push(text('Partial')))

    act(() => result.current.navigate({ search: conversationSearch(new URLSearchParams(), { conversation: other }) }))
    expect(result.current.conversationId).toBe(other)

    await act(async () => {
      run.push(text(' and late'))
      run.end()
      await run.done
    })

    expect(result.current.messages).toEqual([user('Other'), assistant('Other answer')])
    expect(conversationStore.readHotMessages(other)).toEqual([user('Other'), assistant('Other answer')])
    expect(conversationStore.readHotMessages(original)).toEqual([user('Question'), { ...assistant('Partial and late'), error: undefined, generationInfo }])
  })

  test('a new run in the opened conversation is not disturbed by the detached one finishing', async () => {
    const { result } = renderChat('/general?new')
    const original = result.current.conversationId!

    let first!: ReturnType<typeof result.current.send>
    act(() => {
      first = result.current.send('First question')
    })
    await act(async () => first.push(text('First')))

    act(() => result.current.startNewConversation())
    const opened = result.current.conversationId!

    let second!: ReturnType<typeof result.current.send>
    act(() => {
      second = result.current.send('Second question')
    })
    await act(async () => second.push(text('Second')))

    // The first run only now notices its abort
    await act(() => first.done)
    expect(result.current.isStreaming).toBe(true)
    expect(result.current.streamingParts).toEqual([{ type: 'text', text: 'Second' }])

    await act(async () => {
      second.end()
      await second.done
    })
    expect(conversationStore.readHotMessages(opened)).toEqual([user('Second question'), { ...assistant('Second'), error: undefined, generationInfo }])
    expect(conversationStore.readHotMessages(original)).toEqual([user('First question'), { ...assistant('First'), error: undefined, generationInfo }])
  })
})
