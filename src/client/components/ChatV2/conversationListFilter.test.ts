import { describe, expect, test } from 'vitest'
import type { ConversationMeta } from '../../util/conversations/conversationStore'
import { filterConversations } from './conversationListFilter'

const now = new Date(2026, 10, 25, 15, 0).getTime()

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
