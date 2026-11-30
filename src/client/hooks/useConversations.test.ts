import { describe, expect, test, vi } from 'vitest'

vi.mock('../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string() }))
vi.mock('../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))

import { act, renderHook } from '@testing-library/react'
import type { ClientChatMessage } from '../components/ChatV2/messages'
import { bodyKey, conversationStore, INDEX_KEY } from '../util/conversations/conversationStore'
import { useConversation, useConversationMessages, useConversations } from './useConversations'

const user = (content: string): ClientChatMessage => ({ role: 'user', content })
const assistant = (text: string): ClientChatMessage => ({ role: 'assistant', parts: [{ type: 'text', text }] })

const saved = (messages: ClientChatMessage[]) => {
  const { id } = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini' })
  conversationStore.saveMessages(id, messages)
  return id
}

describe('useConversations', () => {
  test('updates when a conversation is saved in this tab', () => {
    const { result } = renderHook(() => useConversations())
    expect(result.current).toEqual([])

    let id = ''
    act(() => {
      id = saved([user('Hello')])
    })
    expect(result.current.map((entry) => entry.id)).toEqual([id])
  })

  test('updates on a storage event from another tab', () => {
    const { result } = renderHook(() => useConversations())
    const entry = {
      id: 'other-tab',
      courseId: 'general',
      title: 'From elsewhere',
      titleSource: 'auto',
      createdAt: 1,
      updatedAt: 1,
      model: 'x',
      attachedFolders: [],
      tier: 'hot',
    }

    act(() => {
      localStorage.setItem(INDEX_KEY, JSON.stringify({ version: 1, entries: [entry], tombstones: [] }))
      window.dispatchEvent(new StorageEvent('storage', { key: INDEX_KEY }))
    })
    expect(result.current.map((e) => e.title)).toEqual(['From elsewhere'])
  })
})

describe('useConversation', () => {
  test("follows a draft's meta and then the saved entry", () => {
    const { id } = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini' })
    const { result } = renderHook(() => useConversation(id))
    expect(result.current?.model).toBe('gpt-5-mini')

    act(() => {
      conversationStore.updateMeta(id, { model: 'gpt-6-luna' })
    })
    expect(result.current?.model).toBe('gpt-6-luna')
  })
})

describe('useConversationMessages', () => {
  test('loads saved messages and saves changes', () => {
    const id = saved([user('Hello')])
    const { result } = renderHook(() => useConversationMessages(id))
    expect(result.current[0]).toEqual([user('Hello')])

    act(() => result.current[1]((prev) => [...prev, assistant('Hi')]))
    expect(result.current[0]).toEqual([user('Hello'), assistant('Hi')])
    expect(conversationStore.readHotMessages(id)).toEqual([user('Hello'), assistant('Hi')])
  })

  test('opening a conversation does not write it again', () => {
    const id = saved([user('Hello')])
    const save = vi.spyOn(conversationStore, 'saveMessages')
    renderHook(() => useConversationMessages(id))
    expect(save).not.toHaveBeenCalled()
    save.mockRestore()
  })

  test('a draft is saved with its first message', () => {
    const { id } = conversationStore.create({ courseId: 'general', model: 'gpt-5-mini' })
    const { result } = renderHook(() => useConversationMessages(id))
    expect(result.current[0]).toEqual([])
    expect(conversationStore.list()).toEqual([])

    act(() => result.current[1]([user('First')]))
    expect(conversationStore.list().map((entry) => entry.id)).toEqual([id])
  })

  test('changing the id loads the other conversation', () => {
    const first = saved([user('First')])
    const second = saved([user('Second')])
    const { result, rerender } = renderHook(({ id }) => useConversationMessages(id), { initialProps: { id: first } })

    rerender({ id: second })
    expect(result.current[0]).toEqual([user('Second')])
    expect(conversationStore.readHotMessages(first)).toEqual([user('First')])
  })

  test('a setter made for an earlier conversation updates that one, not the open one', () => {
    const first = saved([user('First')])
    const second = saved([user('Second')])
    const { result, rerender } = renderHook(({ id }) => useConversationMessages(id), { initialProps: { id: first } })
    const setFirst = result.current[1]

    rerender({ id: second })
    act(() => setFirst((prev) => [...prev, assistant('Late answer')]))

    expect(result.current[0]).toEqual([user('Second')])
    expect(conversationStore.readHotMessages(second)).toEqual([user('Second')])
    expect(conversationStore.readHotMessages(first)).toEqual([user('First'), assistant('Late answer')])
  })

  // The answer finishes in the same React batch as the navigation to another conversation: the setter still belongs to
  // the open conversation when it is called, but the update is rendered together with the switch.
  test('an update made just before the conversation changes is saved to its own conversation', () => {
    const first = saved([user('First')])
    const second = saved([user('Second')])
    const { result, rerender } = renderHook(({ id }) => useConversationMessages(id), { initialProps: { id: second } })
    const setSecond = result.current[1]

    act(() => {
      setSecond((prev) => [...prev, assistant('Answer')])
      rerender({ id: first })
    })

    expect(result.current[0]).toEqual([user('First')])
    expect(conversationStore.readHotMessages(second)).toEqual([user('Second'), assistant('Answer')])
    expect(conversationStore.readHotMessages(first)).toEqual([user('First')])
  })

  test('reloads when another tab changes the messages', () => {
    const id = saved([user('Hello')])
    const { result } = renderHook(() => useConversationMessages(id))

    act(() => {
      localStorage.setItem(bodyKey(id), JSON.stringify({ value: [user('Hello'), assistant('From another tab')], messagesVersion: 2 }))
      window.dispatchEvent(new StorageEvent('storage', { key: bodyKey(id) }))
    })
    expect(result.current[0]).toEqual([user('Hello'), assistant('From another tab')])
  })

  test('keeps its own messages when following is off', () => {
    const id = saved([user('Hello')])
    const { result } = renderHook(() => useConversationMessages(id, { followExternalChanges: false }))

    act(() => {
      localStorage.setItem(bodyKey(id), JSON.stringify({ value: [user('Changed elsewhere')], messagesVersion: 2 }))
      window.dispatchEvent(new StorageEvent('storage', { key: bodyKey(id) }))
    })
    expect(result.current[0]).toEqual([user('Hello')])
  })

  test('without an id there are no messages and nothing is saved', () => {
    const save = vi.spyOn(conversationStore, 'saveMessages')
    const { result } = renderHook(() => useConversationMessages(null))
    expect(result.current[0]).toEqual([])
    act(() => result.current[1]([user('Hello')]))
    expect(save).not.toHaveBeenCalled()
    save.mockRestore()
  })
})
