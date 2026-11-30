import { describe, expect, it } from 'vitest'
import { FeatureEventSchema } from './featureEvents'

describe('FeatureEventSchema', () => {
  it('accepts every event from the event table', () => {
    const events = [
      { feature: 'chat', action: 'send' },
      { feature: 'quote', action: 'explain' },
      { feature: 'quote', action: 'summarize' },
      { feature: 'quote', action: 'translate' },
      { feature: 'quote', action: 'ask_sent' },
      { feature: 'viewer', action: 'open', fileType: 'pdf', source: 'my_files' },
      { feature: 'viewer', action: 'open', fileType: 'md', source: 'agent_link' },
      { feature: 'my_files', action: 'upload', fileCount: 3, fileType: 'pdf' },
      { feature: 'my_files', action: 'upload', fileCount: 2, fileType: 'mixed' },
      { feature: 'my_files', action: 'attach_folder' },
      { feature: 'conversation_history', action: 'opened', tier: 'hot', crossCourse: false },
      { feature: 'conversation_history', action: 'opened', tier: 'cold', crossCourse: true },
      { feature: 'conversation_history', action: 'renamed' },
      { feature: 'conversation_history', action: 'deleted' },
      { feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: 30 },
      { feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: 90 },
      { feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: 365 },
      { feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: 'all' },
      { feature: 'conversation_history', action: 'exported_zip' },
      { feature: 'conversation_history', action: 'storage_full' },
    ]
    for (const event of events) {
      expect(FeatureEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
  })

  it('rejects unknown features and actions', () => {
    expect(FeatureEventSchema.safeParse({ feature: 'rag', action: 'send' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'chat', action: 'delete' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'my_files', action: 'delete' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'chat' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'imported' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history' }).success).toBe(false)
  })

  it('rejects extras on the wrong feature or action', () => {
    expect(FeatureEventSchema.safeParse({ feature: 'chat', action: 'send', fileType: 'pdf' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'quote', action: 'explain', source: 'quote' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'my_files', action: 'attach_folder', fileCount: 1 }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'renamed', tier: 'hot' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'deleted', olderThanDays: 30 }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: 30, tier: 'hot' }).success).toBe(false)
  })

  it('rejects unknown fields such as a user or a path', () => {
    expect(FeatureEventSchema.safeParse({ feature: 'chat', action: 'send', userId: 'u1' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'viewer', action: 'open', fileType: 'pdf', source: 'quote', path: '/a.pdf' }).success).toBe(false)
    expect(
      FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'opened', tier: 'hot', crossCourse: false, conversationId: 'c1' }).success,
    ).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'renamed', title: 'Notes' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'deleted', courseId: 'hy-opt-cur-1' }).success).toBe(false)
  })

  it('rejects invalid extras', () => {
    expect(FeatureEventSchema.safeParse({ feature: 'viewer', action: 'open', fileType: 'docx', source: 'quote' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'viewer', action: 'open', fileType: 'pdf', source: 'menu' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'viewer', action: 'open', fileType: 'pdf' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'my_files', action: 'upload', fileCount: 0, fileType: 'pdf' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'my_files', action: 'upload', fileCount: 1, fileType: 'notes/a.pdf' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'opened', tier: 'warm', crossCourse: false }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'opened', tier: 'hot' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'opened', tier: 'hot', crossCourse: 'yes' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: 7 }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'bulk_deleted', olderThanDays: '30' }).success).toBe(false)
    expect(FeatureEventSchema.safeParse({ feature: 'conversation_history', action: 'bulk_deleted' }).success).toBe(false)
  })
})
