// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { isPromptDraft, isPromptScheduled } from './prompt'

const now = new Date('2027-01-12T09:00:00Z')
const past = '2027-01-12T08:59:00Z'
const future = '2027-01-12T09:01:00Z'

describe('isPromptDraft', () => {
  test('an unscheduled course draft is a draft', () => {
    expect(isPromptDraft({ type: 'CHAT_INSTANCE', published: false }, now)).toBe(true)
    expect(isPromptDraft({ type: 'CHAT_INSTANCE', published: false, publishAt: null }, now)).toBe(true)
  })

  test('a draft scheduled in the future is still a draft', () => {
    expect(isPromptDraft({ type: 'CHAT_INSTANCE', published: false, publishAt: future }, now)).toBe(true)
  })

  test('a draft whose publish time has come is published', () => {
    expect(isPromptDraft({ type: 'CHAT_INSTANCE', published: false, publishAt: past }, now)).toBe(false)
    expect(isPromptDraft({ type: 'CHAT_INSTANCE', published: false, publishAt: now }, now)).toBe(false)
  })

  test('published and legacy course prompts are not drafts', () => {
    expect(isPromptDraft({ type: 'CHAT_INSTANCE', published: true }, now)).toBe(false)
    expect(isPromptDraft({ type: 'CHAT_INSTANCE', published: null }, now)).toBe(false)
  })

  test('a personal prompt is never a draft', () => {
    expect(isPromptDraft({ type: 'PERSONAL', published: false, publishAt: future }, now)).toBe(false)
  })
})

describe('isPromptScheduled', () => {
  test('is true only for a draft with a publish time still to come', () => {
    expect(isPromptScheduled({ type: 'CHAT_INSTANCE', published: false, publishAt: future }, now)).toBe(true)
    expect(isPromptScheduled({ type: 'CHAT_INSTANCE', published: false, publishAt: past }, now)).toBe(false)
    expect(isPromptScheduled({ type: 'CHAT_INSTANCE', published: false, publishAt: null }, now)).toBe(false)
    expect(isPromptScheduled({ type: 'CHAT_INSTANCE', published: true, publishAt: future }, now)).toBe(false)
  })
})
