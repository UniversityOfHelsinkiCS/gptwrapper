import { describe, expect, test, vi } from 'vitest'

vi.mock('../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string() }))
vi.mock('../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))

const opfs = vi.hoisted(() => ({ current: null as null | ReturnType<typeof import('../../test/fakeOpfs').createFakeOpfs> }))

// The app's store gets an in-memory OPFS as its cold tier.
vi.mock('../util/conversations/coldStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../util/conversations/coldStorage')>()
  const { createFakeOpfs } = await import('../../test/fakeOpfs')
  opfs.current = createFakeOpfs()
  return { ...actual, defaultColdStorage: () => actual.createOpfsColdStorage(opfs.current!.getRoot) }
})

import { act, renderHook, waitFor } from '@testing-library/react'
import { type ClientChatMessage, serializeMessages } from '../components/ChatV2/messages'
import { bodyKey, conversationStore, INDEX_KEY } from '../util/conversations/conversationStore'
import { useConversationMessages } from './useConversations'

const user = (content: string): ClientChatMessage => ({ role: 'user', content })

const seedCold = (id: string, messages: ClientChatMessage[] | null) => {
  const entry = { id, courseId: 'general', title: id, titleSource: 'auto', createdAt: 1, updatedAt: 1, model: 'x', attachedFolders: [], tier: 'cold' }
  localStorage.setItem(INDEX_KEY, JSON.stringify({ version: 1, entries: [entry], tombstones: [] }))
  const files = opfs.current!.filesOf('conversations')
  if (messages) files.set(`${id}.json`, serializeMessages(messages))
  else files.delete(`${id}.json`)
}

describe('useConversationMessages with a cold conversation', () => {
  test('is loading, then has the messages, which are moved to localStorage', async () => {
    seedCold('cold-1', [user('From OPFS')])
    const { result } = renderHook(() => useConversationMessages('cold-1'))
    expect(result.current[0]).toEqual([])
    expect(result.current[2]).toBe('loading')

    // Nothing set while loading is kept or saved.
    act(() => result.current[1]([user('Too early')]))

    await waitFor(() => expect(result.current[2]).toBe('ready'))
    expect(result.current[0]).toEqual([user('From OPFS')])
    expect(conversationStore.get('cold-1')?.tier).toBe('hot')
    expect(localStorage.getItem(bodyKey('cold-1'))).toBe(serializeMessages([user('From OPFS')]))
    await waitFor(() => expect(opfs.current!.filesOf('conversations').has('cold-1.json')).toBe(false))
  })

  test('fails when the cold conversation cannot be read, and saves nothing', async () => {
    seedCold('cold-2', null)
    const { result } = renderHook(() => useConversationMessages('cold-2'))
    await waitFor(() => expect(result.current[2]).toBe('failed'))
    expect(result.current[0]).toEqual([])

    act(() => result.current[1]([user('Would overwrite')]))
    expect(result.current[0]).toEqual([])
    expect(localStorage.getItem(bodyKey('cold-2'))).toBeNull()
    expect(conversationStore.get('cold-2')?.tier).toBe('cold')
  })
})
