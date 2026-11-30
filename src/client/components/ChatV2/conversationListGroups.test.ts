import { describe, expect, test } from 'vitest'
import type { ConversationMeta } from '../../util/conversations/conversationStore'
import { conversationGroupOf, filterConversations, groupConversations } from './conversationListGroups'

// Wednesday 2026-11-25 15:00 local time
const now = new Date(2026, 10, 25, 15, 0).getTime()
const at = (month: number, day: number, hour = 12) => new Date(2026, month, day, hour).getTime()

const meta = (id: string, updatedAt: number, extra: Partial<ConversationMeta> = {}): ConversationMeta => ({
  id,
  courseId: 'general',
  title: id,
  titleSource: 'auto',
  createdAt: updatedAt,
  updatedAt,
  model: 'gpt-5-mini',
  attachedFolders: [],
  tier: 'hot',
  ...extra,
})

describe('conversationGroupOf', () => {
  test('groups by local calendar day', () => {
    expect(conversationGroupOf(at(10, 25, 0), now)).toBe('today')
    expect(conversationGroupOf(now + 60_000, now)).toBe('today')
    expect(conversationGroupOf(at(10, 24, 23), now)).toBe('yesterday')
    expect(conversationGroupOf(at(10, 24, 0), now)).toBe('yesterday')
    expect(conversationGroupOf(at(10, 23, 23), now)).toBe('previous7Days')
    expect(conversationGroupOf(at(10, 18, 0), now)).toBe('previous7Days')
    expect(conversationGroupOf(at(10, 17, 23), now)).toBe('previous30Days')
    expect(conversationGroupOf(at(9, 26, 0), now)).toBe('previous30Days')
    expect(conversationGroupOf(at(9, 25, 23), now)).toBe('older')
  })
})

describe('groupConversations', () => {
  test('keeps the order within a group and leaves out empty groups', () => {
    const list = [meta('a', at(10, 25, 14)), meta('b', at(10, 25, 9)), meta('c', at(10, 20)), meta('d', at(0, 1))]
    expect(groupConversations(list, now).map(({ key, conversations }) => [key, conversations.map(({ id }) => id)])).toEqual([
      ['today', ['a', 'b']],
      ['previous7Days', ['c']],
      ['older', ['d']],
    ])
  })
})

describe('filterConversations', () => {
  const list = [
    meta('Derivatives', now),
    meta('Essay plan', now, { courseId: 'otm-123' }),
    meta('Lab report', now, { courseId: 'hy-opt-cur-1', courseName: 'Physics' }),
  ]
  const label = (conversation: ConversationMeta) => conversation.courseName ?? conversation.courseId

  test('matches the title, the course label and the course id, ignoring case', () => {
    expect(filterConversations(list, 'DERIV', label).map(({ id }) => id)).toEqual(['Derivatives'])
    expect(filterConversations(list, 'physics', label).map(({ id }) => id)).toEqual(['Lab report'])
    expect(filterConversations(list, 'hy-opt', label).map(({ id }) => id)).toEqual(['Lab report'])
    expect(filterConversations(list, 'otm', label).map(({ id }) => id)).toEqual(['Essay plan'])
  })

  test('an empty query keeps everything', () => {
    expect(filterConversations(list, '  ', label)).toBe(list)
  })
})
