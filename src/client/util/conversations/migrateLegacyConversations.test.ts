import { beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string(), DEFAULT_MODEL: 'default-model' }))
vi.mock('../featureEvents', () => ({ trackFeatureEvent: vi.fn() }))

import i18next from 'i18next'
import { oldFormatMessages } from '../../components/ChatV2/__fixtures__/oldFormatMessages'
import { type ClientChatMessage, MESSAGES_VERSION, parseStoredMessages, serializeMessages } from '../../components/ChatV2/messages'
import en from '../../locales/en.json'
import safeLocalStorage from '../safeLocalStorage'
import { type ConversationStorage, createConversationStore } from './conversationStore'
import { MIGRATED_KEY, migrateLegacyConversations, migrateLegacyConversationsOnAppStart } from './migrateLegacyConversations'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})

const START = new Date(2026, 10, 30, 12).getTime()

type MigrationStorage = ConversationStorage & { keys(): string[] }

const makeStore = (storage: ConversationStorage = safeLocalStorage) => {
  let next = 0
  return createConversationStore({ t: i18n.t, now: () => START, randomId: () => `id-${++next}`, storage, eventTarget: new EventTarget() })
}

/** localStorage-backed storage that reports a full storage for new conversations' messages while `full` is set. */
const fillableStorage = () => {
  const state = { full: false }
  const storage: MigrationStorage = {
    getItem: (key) => safeLocalStorage.getItem(key),
    trySetItem: (key, value) => (state.full && key.startsWith('chat-conversation-') ? 'quota' : safeLocalStorage.trySetItem(key, value)),
    removeItem: (key) => safeLocalStorage.removeItem(key),
    keys: () => safeLocalStorage.keys(),
  }
  return { storage, state }
}

const setState = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify({ value }))

const currentMessages: ClientChatMessage[] = [
  { role: 'user', content: 'How do I reverse a list?' },
  { role: 'assistant', parts: [{ type: 'text', text: 'Use reversed().' }] },
]

describe('migrateLegacyConversations', () => {
  test('moves old-format and current-format conversations into the store with their settings', () => {
    localStorage.setItem('general-chat-messages', JSON.stringify({ value: oldFormatMessages }))
    localStorage.setItem('course-hy-opt-cur-1-chat-messages', serializeMessages(currentMessages))
    setState('model-v2', 'gpt-5-mini')
    setState('general-active-prompt', { id: 'p1', name: 'Biology helper', systemMessage: 'be nice' })
    setState('course-hy-opt-cur-1-attached-folders', ['Notes', 'bad/name', 'Notes'])
    const store = makeStore()

    expect(migrateLegacyConversations({ store })).toBe('migrated')

    const general = store.list().find((entry) => entry.courseId === 'general')
    const course = store.list().find((entry) => entry.courseId === 'hy-opt-cur-1')
    expect(general).toMatchObject({
      title: 'Explain **Pythagoras** & <script>alert(1)</script>',
      titleSource: 'auto',
      model: 'gpt-5-mini',
      promptId: 'p1',
      promptName: 'Biology helper',
      attachedFolders: [],
      createdAt: START,
      updatedAt: START,
      tier: 'hot',
    })
    expect(general?.courseName).toBeUndefined()
    expect(course).toMatchObject({ title: 'How do I reverse a list?', model: 'gpt-5-mini', attachedFolders: ['Notes'] })
    expect(course?.promptId).toBeUndefined()

    expect(store.readHotMessages(general!.id)).toEqual(parseStoredMessages(JSON.stringify({ value: oldFormatMessages })))
    expect(store.readHotMessages(course!.id)).toEqual(currentMessages)
    expect(JSON.parse(localStorage.getItem(`chat-conversation-${course!.id}`)!).messagesVersion).toBe(MESSAGES_VERSION)

    expect(store.getActive('general')).toBe(general!.id)
    expect(store.getActive('hy-opt-cur-1')).toBe(course!.id)
    expect(localStorage.getItem('general-chat-messages')).toBeNull()
    expect(localStorage.getItem('course-hy-opt-cur-1-chat-messages')).toBeNull()
    expect(localStorage.getItem(MIGRATED_KEY)).toBe('1')
  })

  test('keeps the active prompt, removes temperatures and leaves other keys alone', () => {
    setState('general-active-prompt', { id: 'p1', name: 'Tutor' })
    setState('general-chat-model-temperature', 0.5)
    setState('course-otm-1-chat-model-temperature', 0.7)
    setState('general-attached-folders', ['Notes'])
    localStorage.setItem('unrelated-chat-messages', 'keep')

    expect(migrateLegacyConversations({ store: makeStore() })).toBe('migrated')

    expect(localStorage.getItem('general-active-prompt')).not.toBeNull()
    expect(localStorage.getItem('general-attached-folders')).not.toBeNull()
    expect(localStorage.getItem('general-chat-model-temperature')).toBeNull()
    expect(localStorage.getItem('course-otm-1-chat-model-temperature')).toBeNull()
    expect(localStorage.getItem('unrelated-chat-messages')).toBe('keep')
  })

  test('an empty old conversation is removed without making a conversation', () => {
    localStorage.setItem('general-chat-messages', JSON.stringify({ value: [] }))
    const store = makeStore()

    expect(migrateLegacyConversations({ store })).toBe('migrated')

    expect(store.list()).toEqual([])
    expect(store.getActive('general')).toBeNull()
    expect(localStorage.getItem('general-chat-messages')).toBeNull()
  })

  test('without a stored model the default model is used', () => {
    localStorage.setItem('general-chat-messages', serializeMessages(currentMessages))
    const store = makeStore()

    migrateLegacyConversations({ store })

    expect(store.list()[0].model).toBe('default-model')
  })

  test('an old conversation stays when its new keys cannot be written, and moves on the next start', () => {
    localStorage.setItem('general-chat-messages', serializeMessages(currentMessages))
    localStorage.setItem('course-otm-1-chat-messages', serializeMessages(currentMessages))
    const { storage, state } = fillableStorage()
    state.full = true

    expect(migrateLegacyConversations({ store: makeStore(storage), storage })).toBe('incomplete')

    expect(localStorage.getItem('general-chat-messages')).toBe(serializeMessages(currentMessages))
    expect(localStorage.getItem('course-otm-1-chat-messages')).toBe(serializeMessages(currentMessages))
    expect(localStorage.getItem(MIGRATED_KEY)).toBeNull()
    expect(makeStore(storage).list()).toEqual([])

    state.full = false
    const store = makeStore(storage)
    expect(migrateLegacyConversations({ store, storage })).toBe('migrated')

    expect(store.list().map((entry) => entry.courseId)).toEqual(expect.arrayContaining(['general', 'otm-1']))
    expect(localStorage.getItem('general-chat-messages')).toBeNull()
    expect(localStorage.getItem(MIGRATED_KEY)).toBe('1')
  })

  test('runs only once', () => {
    localStorage.setItem('general-chat-messages', serializeMessages(currentMessages))
    const store = makeStore()
    expect(migrateLegacyConversations({ store })).toBe('migrated')

    localStorage.setItem('general-chat-messages', serializeMessages(currentMessages))
    expect(migrateLegacyConversations({ store })).toBe('already_migrated')

    expect(store.list()).toHaveLength(1)
    expect(localStorage.getItem('general-chat-messages')).not.toBeNull()
  })
})

describe('migrateLegacyConversationsOnAppStart', () => {
  test('migrates in the full app', () => {
    localStorage.setItem('general-chat-messages', serializeMessages(currentMessages))
    const store = makeStore()

    expect(migrateLegacyConversationsOnAppStart('?model=gpt-5-mini', { store })).toBe('migrated')
    expect(store.list()).toHaveLength(1)
  })

  test('never migrates in embedded mode', () => {
    localStorage.setItem('course-otm-1-chat-messages', serializeMessages(currentMessages))
    setState('course-otm-1-chat-model-temperature', 0.5)
    const store = makeStore()

    expect(migrateLegacyConversationsOnAppStart('?embedded=true', { store })).toBe('embedded')

    expect(store.list()).toEqual([])
    expect(localStorage.getItem('course-otm-1-chat-messages')).not.toBeNull()
    expect(localStorage.getItem('course-otm-1-chat-model-temperature')).not.toBeNull()
    expect(localStorage.getItem(MIGRATED_KEY)).toBeNull()
  })
})
