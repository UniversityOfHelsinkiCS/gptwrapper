import { beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('../../../config', async () => ({ ValidModelNameSchema: (await import('zod/v4')).z.string() }))

import i18next from 'i18next'
import type { UserMessage } from '../../../shared/chat'
import type { ClientChatMessage } from '../../components/ChatV2/messages'
import en from '../../locales/en.json'
import fi from '../../locales/fi.json'
import { deriveConversationTitle, deriveTitle, shortenTitle, TITLE_MAX_LENGTH } from './title'

const i18n = i18next.createInstance()
const createdAt = new Date(2026, 10, 30, 12).getTime()

beforeAll(async () => {
  await i18n.init({ resources: { en, fi }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})

const user = (content: UserMessage['content'], extra: Partial<UserMessage> = {}): UserMessage => ({ role: 'user', content, ...extra })

describe('shortenTitle', () => {
  test('collapses whitespace', () => {
    expect(shortenTitle('  What is\n\n a   monad?\t')).toBe('What is a monad?')
  })

  test('keeps a title of exactly the maximum length', () => {
    const text = 'a'.repeat(TITLE_MAX_LENGTH)
    expect(shortenTitle(text)).toBe(text)
  })

  test('cuts a long title at a word boundary', () => {
    const text = 'Explain the difference between supervised and unsupervised learning with examples please'
    const title = shortenTitle(text)
    expect(title).toBe('Explain the difference between supervised and unsupervised…')
    expect(title.length).toBeLessThanOrEqual(TITLE_MAX_LENGTH + 1)
  })

  test('cuts one long word in the middle', () => {
    expect(shortenTitle('x'.repeat(100))).toBe(`${'x'.repeat(TITLE_MAX_LENGTH)}…`)
  })

  test('does not cut back to a space near the start', () => {
    const text = `Hi ${'y'.repeat(100)}`
    expect(shortenTitle(text)).toBe(`${text.slice(0, TITLE_MAX_LENGTH)}…`)
  })
})

describe('deriveTitle', () => {
  test('uses the typed text', () => {
    expect(deriveTitle(user('How do I sort a list?'), i18n.t, createdAt)).toBe('How do I sort a list?')
  })

  test('uses only the text parts of content arrays', () => {
    const message = user([
      { type: 'text', text: 'What is in' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
      { type: 'text', text: 'this picture?' },
    ])
    expect(deriveTitle(message, i18n.t, createdAt)).toBe('What is in this picture?')
  })

  test('leaves quotes out', () => {
    const message = user('What does this mean?', { quotes: [{ kind: 'text', path: 'Files/notes.md', text: 'A long quoted passage' }] })
    expect(deriveTitle(message, i18n.t, createdAt)).toBe('What does this mean?')
  })

  test("uses a quick action's name, not the request sent to the model", () => {
    const message = user('Explain the following quoted text in simple terms.', {
      quickAction: 'explain',
      quotes: [{ kind: 'text', path: 'Files/notes.md', text: 'Quoted' }],
    })
    expect(deriveTitle(message, i18n.t, createdAt)).toBe('Explain')
    expect(deriveTitle({ ...message, quickAction: 'summarize' }, i18n.t, createdAt)).toBe('Summarize')
    expect(deriveTitle({ ...message, quickAction: 'translate' }, i18n.t, createdAt)).toBe('Translate')
  })

  test('uses the visible text of a quiz answer', () => {
    const message = user('My answer: B', { quizAnswer: { callId: 'call-1', selected: ['b'] } })
    expect(deriveTitle(message, i18n.t, createdAt)).toBe('My answer: B')
  })

  test('uses the file name of an attachment-only message', () => {
    expect(deriveTitle(user('', { attachments: 'lecture-notes.pdf' }), i18n.t, createdAt)).toBe('lecture-notes.pdf')
    expect(deriveTitle(user('   ', { attachments: 'lecture-notes.pdf' }), i18n.t, createdAt)).toBe('lecture-notes.pdf')
  })

  test('falls back to "New conversation" and the date, translated', () => {
    expect(deriveTitle(user(''), i18n.t, createdAt)).toBe('New conversation 11/30/2026')
    expect(deriveTitle(undefined, i18n.t, createdAt)).toBe('New conversation 11/30/2026')
    const fiT = i18n.getFixedT('fi')
    expect(deriveTitle(user(''), fiT, createdAt)).toBe('Uusi keskustelu 30.11.2026')
  })
})

describe('deriveConversationTitle', () => {
  test('uses the first user message', () => {
    const messages: ClientChatMessage[] = [
      { role: 'assistant', parts: [{ type: 'text', text: 'Hello! How can I help?' }] },
      user('First question'),
      user('Second question'),
    ]
    expect(deriveConversationTitle(messages, i18n.t, createdAt)).toBe('First question')
  })

  test('falls back when there is no user message', () => {
    expect(deriveConversationTitle([], i18n.t, createdAt)).toBe('New conversation 11/30/2026')
  })
})
