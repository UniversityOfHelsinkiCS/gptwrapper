import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { startTestServer } from '../../tests/testServer'
import { setMembership } from '../../tests/membership'

vi.mock('../../db/models', () => ({
  ChatInstance: { findOne: vi.fn(), findByPk: vi.fn() },
  Discussion: { create: vi.fn() },
  Enrolment: { findOne: vi.fn() },
  Prompt: { findByPk: vi.fn() },
  PromptUsage: { create: vi.fn() },
  RagIndex: {},
  Responsibility: { findOne: vi.fn() },
  User: {},
  UserChatInstanceUsage: { findOrCreate: vi.fn() },
}))

vi.mock('../../services/chatInstances/usage', async (importOriginal) => ({
  checkCourseUsage: vi.fn(() => true),
  checkUsage: (await importOriginal<typeof import('../../services/chatInstances/usage')>()).checkUsage,
  calculateUsage: (await importOriginal<typeof import('../../services/chatInstances/usage')>()).calculateUsage,
  getCourseTokenLimit: vi.fn(() => 50_000),
  getUsage: vi.fn(async () => 0),
  getUserTokenLimit: vi.fn(async () => 100_000),
  incrementCourseUsage: vi.fn(),
  incrementUsage: vi.fn(),
}))

vi.mock('../../services/chatInstances/modelUsage', () => ({ recordModelUsage: vi.fn() }))

vi.mock('../../services/chatInstances/costBudget', async (importOriginal) => ({
  getBudgetUsage: vi.fn(),
  isBudgetExhausted: (await importOriginal<typeof import('../../services/chatInstances/costBudget')>()).isBudgetExhausted,
}))

// The real search needs the vector DB; the mock search (used with the mock model) is kept real.
vi.mock('../../services/rag/search', () => ({ search: vi.fn() }))
vi.mock('../../util/config', async (importOriginal) => ({ ...(await importOriginal<object>()), VECTORDB_DISABLED: false }))
vi.mock('../../services/langchain/fileSearchResultsStore', () => ({ ToolResultStore: { saveResults: vi.fn() } }))

vi.mock('../../util/logger', () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}))

vi.mock('@sentry/node', () => ({ captureException: vi.fn() }))
vi.mock('../../services/featureEvents', () => ({ recordFeatureEvent: vi.fn() }))
vi.mock('../../util/redis', async () => (await import('../../tests/fakeRedis')).fakeRedisModule())

import { validModels } from '@config'
import v4Router from './v4'
import { ChatInstance, Discussion, Prompt, PromptUsage, UserChatInstanceUsage } from '../../db/models'
import { getUsage, getUserTokenLimit, incrementCourseUsage, incrementUsage } from '../../services/chatInstances/usage'
import { recordModelUsage } from '../../services/chatInstances/modelUsage'
import { getBudgetUsage } from '../../services/chatInstances/costBudget'
import { mockSubagent } from '../../services/agent/tools/mockSubagent'
import type { ChatEvent } from '../../../shared/agentChat'
import { MOCK_FLAKY_ERROR, MOCK_FLAKY_PREFIX, MockModel } from '../../services/langchain/MockModel'
import { ToolResultStore } from '../../services/langchain/fileSearchResultsStore'
import { runAgent } from '../../services/agent/runAgent'
import { PostStreamSchemaV4 } from '../../../shared/agentChat'
import { fakeRedisStore } from '../../tests/fakeRedis'
import { clearLocalRuns } from '../../services/agent/resumableRuns'
import { recordFeatureEvent } from '../../services/featureEvents'

let currentUser = { id: 'user-1', isAdmin: false }

const api = startTestServer('/ai/v4', v4Router, () => currentUser)

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('USAGE_ENFORCEMENT', 'tokens')
  currentUser = { id: 'user-1', isAdmin: false }
  vi.mocked(getUsage).mockResolvedValue(0)
  vi.mocked(getUserTokenLimit).mockResolvedValue(100_000)
})

/** The /stream route reads its JSON payload out of a multipart `data` field. The real MockModel answers. */
const stream = ({
  message = 'say hello world',
  model = 'mock',
  promptId,
  courseId,
  history = [],
  quizAnswer,
  quotes,
  quickAction,
  viewerFile,
  resumeRunId,
}: {
  message?: string
  model?: string
  promptId?: string
  courseId?: string
  history?: unknown[]
  quizAnswer?: unknown
  quotes?: unknown
  quickAction?: string
  viewerFile?: unknown
  resumeRunId?: string
} = {}) => {
  const form = new FormData()
  form.append(
    'data',
    JSON.stringify({
      options: {
        chatMessages: [
          ...history,
          {
            role: 'user',
            content: message,
            ...(quizAnswer ? { quizAnswer } : {}),
            ...(quotes ? { quotes } : {}),
            ...(quickAction ? { quickAction } : {}),
            ...(viewerFile ? { viewerFile } : {}),
          },
        ],
        generationInfo: {
          model,
          promptInfo: promptId ? { type: 'saved', id: promptId, name: 'Essay helper' } : { type: 'custom', systemMessage: 'You are helpful' },
        },
        ...(resumeRunId ? { resumeRunId } : {}),
      },
      ...(courseId ? { courseId } : {}),
    }),
  )

  return api.fetch(`/ai/v4/stream`, { method: 'POST', body: form })
}

const readEvents = async (response: Response): Promise<ChatEvent[]> =>
  (await response.text())
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as ChatEvent)

const textOf = (events: ChatEvent[]) =>
  events
    .filter((e) => e.type === 'text.delta')
    .map((e) => e.text)
    .join('')

const savedPrompt = (type: string, overrides = {}) =>
  ({
    id: 'prompt-1',
    userId: 'user-1',
    name: 'Essay helper',
    type,
    systemMessage: 'You help with essays',
    messages: [],
    language: null,
    ragIndex: null,
    ...overrides,
  }) as any

describe('POST /ai/v4/stream', () => {
  test('streams the answer as NDJSON text deltas followed by usage', async () => {
    const response = await stream({ message: 'say hello world' })
    const events = await readEvents(response)

    expect(response.status).toBe(200)
    expect(textOf(events)).toBe('hello world')
    expect(events.every((e) => e.type !== 'text.delta' || e.path.length === 0)).toBe(true)
    expect(events.at(-1)).toEqual({ type: 'usage', inputTokens: 0, outputTokens: 0 })
    expect(incrementUsage).toHaveBeenCalledWith(currentUser, 0)
  })

  test('records the usage by model for the user only, outside a course', async () => {
    await (await stream({ message: 'say hello world' })).text()

    expect(recordModelUsage).toHaveBeenCalledWith({
      userId: 'user-1',
      courseUsageId: undefined,
      usage: { mock: { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 } },
    })
    expect(UserChatInstanceUsage.findOrCreate).not.toHaveBeenCalled()
  })

  test('answers from the mock document search when the prompt has a RAG index', async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('PERSONAL', { ragIndex: { id: 7, metadata: { name: 'Materials', language: 'en' } } }))

    const events = await readEvents(await stream({ message: 'rag please', promptId: 'prompt-1' }))

    expect(textOf(events)).toContain('Ok! Got some great results from that mock tool call!')
    expect(textOf(events)).toContain('This is the first mock document.')

    const files = ['mock_document1.pdf', 'mock_document2.pdf', 'mock_document3.pdf'].map((fileName) =>
      expect.objectContaining({ fileName, excerpt: expect.any(String) }),
    )
    expect(events.filter((e) => e.type.startsWith('tool.'))).toEqual([
      { type: 'tool.start', path: [], callId: 'mock_document_search_id', name: 'document_search', input: { query: 'mock test query' } },
      { type: 'tool.end', path: [], callId: 'mock_document_search_id', status: 'ok', result: { files } },
    ])
    expect(events.findIndex((e) => e.type === 'tool.end')).toBeLessThan(events.findIndex((e) => e.type === 'text.delta'))
    expect(ToolResultStore.saveResults).toHaveBeenCalledWith(
      'mock_document_search_id',
      expect.arrayContaining([expect.objectContaining({ content: 'This is the first mock document.' })]),
      currentUser,
    )
  })

  test('multitool: two tool calls in one turn both start and end before the answer', async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('PERSONAL', { ragIndex: { id: 7, metadata: { name: 'Materials', language: 'en' } } }))

    const events = await readEvents(await stream({ message: 'multitool', promptId: 'prompt-1' }))
    const toolEvents = events.filter((e) => e.type.startsWith('tool.')) as Extract<ChatEvent, { callId: string }>[]

    expect(toolEvents.filter((e) => e.type === 'tool.start').map((e) => e.callId)).toEqual(['mock_multitool_1', 'mock_multitool_2'])
    expect(
      toolEvents
        .filter((e) => e.type === 'tool.end')
        .map((e) => e.callId)
        .sort(),
    ).toEqual(['mock_multitool_1', 'mock_multitool_2'])
    expect(textOf(events)).toContain('Ok! Got some great results from that mock tool call!')
  })

  test('a failing tool ends as an error and the model still answers', async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('PERSONAL', { ragIndex: { id: 7, metadata: { name: 'Materials', language: 'en' } } }))
    vi.mocked(ToolResultStore.saveResults).mockRejectedValueOnce(new Error('redis down'))

    const events = await readEvents(await stream({ message: 'rag please', promptId: 'prompt-1' }))

    expect(events).toContainEqual(expect.objectContaining({ type: 'tool.end', callId: 'mock_document_search_id', status: 'error' }))
    expect(events.some((e) => e.type === 'error')).toBe(false)
    expect(textOf(events)).toContain('Ok! Got some great results from that mock tool call!')
  })

  test('appends the instructions of enabled tools to the system message', async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('PERSONAL', { ragIndex: { id: 7, metadata: { name: 'Materials', language: 'en' } } }))
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')

    await (await stream({ message: 'say hi', promptId: 'prompt-1' })).text()

    const systemMessages = (spy.mock.calls[0][0] as { type: string; content: unknown }[]).filter((m) => m.type === 'system')
    spy.mockRestore()
    expect(String(systemMessages.at(-1)?.content)).toMatch(/^You help with essays\n\n## Tool: document_search\n\nUse document_search/)
  })

  test('sends a quote to the model before the question, delimited as quoted material', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    const quotes = [{ kind: 'text', path: 'Course/week3/notes.md', heading: 'Eigenvalues', text: 'An eigenvector keeps its direction.' }]

    const response = await stream({ message: 'say what this means', quotes })
    await response.text()
    const messages = spy.mock.calls[0][0] as { type: string; content: unknown }[]
    spy.mockRestore()

    expect(response.status).toBe(200)
    expect(messages.at(-1)).toMatchObject({
      type: 'human',
      content:
        'The student quoted this from their file "Course/week3/notes.md", section "Eigenvalues":\n<quote>\nAn eigenvector keeps its direction.\n</quote>\n\nsay what this means',
    })
  })

  test('rejects more than 3 quotes', async () => {
    const quote = { kind: 'text', path: 'notes.md', text: 'x' }
    const response = await stream({ message: 'hi', quotes: [quote, quote, quote, quote] })
    expect(response.status).toBe(400)
  })

  test('names the file open in the viewer before the quotes and the question', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    const quotes = [{ kind: 'text', path: 'Course/book.pdf', page: 3, text: 'A lemma.' }]

    const response = await stream({ message: 'explain', quotes, viewerFile: { path: 'Course/book.pdf', page: 3 } })
    await response.text()
    const messages = spy.mock.calls[0][0] as { type: string; content: unknown }[]
    spy.mockRestore()

    expect(response.status).toBe(200)
    expect(messages.at(-1)).toMatchObject({
      type: 'human',
      content:
        'The student has "Course/book.pdf" open in the file viewer, at page 3.\n\nThe student quoted this from their file "Course/book.pdf", page 3:\n<quote>\nA lemma.\n</quote>\n\nexplain',
    })
  })

  test('rejects an invalid open file', async () => {
    expect((await stream({ message: 'hi', viewerFile: { path: 'a.pdf', page: 0 } })).status).toBe(400)
    expect((await stream({ message: 'hi', viewerFile: { path: '' } })).status).toBe(400)
  })

  test('sends earlier tool parts to the model as text summaries, not tool calls', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    const history = [
      { role: 'user', content: 'when is the exam?' },
      {
        role: 'assistant',
        parts: [
          {
            type: 'tool',
            callId: 'old',
            name: 'document_search',
            input: { query: 'exam' },
            status: 'ok',
            result: { files: [{ fileName: 'a.pdf', excerpt: 'On Monday.' }] },
          },
          { type: 'text', text: 'On Monday.' },
        ],
      },
    ]

    const response = await stream({ message: 'say thanks', history })
    await response.text()

    const messages = spy.mock.calls[0][0] as { type: string; content: unknown; tool_calls?: unknown[] }[]
    spy.mockRestore()
    expect(response.status).toBe(200)
    const assistant = messages.find((m) => m.type === 'ai')
    expect(assistant?.content).toBe('[Searched the course materials for "exam". Results (excerpts):\n- a.pdf: "On Monday."\n]\n\nOn Monday.')
    expect(assistant?.tool_calls ?? []).toEqual([])
    expect(messages.some((m) => m.type === 'tool')).toBe(false)
  })

  test('streams the reasoning of a `think` answer before its text', async () => {
    const events = await readEvents(await stream({ message: 'think the answer' }))
    const deltas = events.filter((e) => e.type === 'reasoning.delta' || e.type === 'text.delta')

    expect(deltas.map((e) => e.type)).toEqual(['reasoning.delta', 'reasoning.delta', 'reasoning.delta', 'text.delta'])
    expect(
      deltas
        .filter((e) => e.type === 'reasoning.delta')
        .map((e) => e.text)
        .join(''),
    ).toBe('**Reading the question**\n\nThe user wants a mock answer after some mock thinking.')
    expect(deltas.every((e) => e.path.length === 0)).toBe(true)
    expect(textOf(events)).toBe('the answer')
  })

  test('does not stream reasoning for a model without a reasoning config', async () => {
    const mock = validModels.find((m) => m.name === 'mock')!
    const reasoning = mock.reasoning
    delete mock.reasoning
    try {
      const events = await readEvents(await stream({ message: 'think the answer' }))
      expect(events.some((e) => e.type === 'reasoning.delta')).toBe(false)
      expect(textOf(events)).toBe('the answer')
    } finally {
      mock.reasoning = reasoning
    }
  })

  test('never sends earlier reasoning back to the model', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    const history = [
      { role: 'user', content: 'think hard' },
      {
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'SECRET REASONING', durationMs: 2000 },
          { type: 'text', text: 'hard' },
        ],
      },
    ]

    const response = await stream({ message: 'say thanks', history })
    await response.text()

    const messages = spy.mock.calls[0][0] as { type: string; content: unknown }[]
    spy.mockRestore()
    expect(response.status).toBe(200)
    expect(messages.find((m) => m.type === 'ai')?.content).toBe('hard')
    expect(JSON.stringify(messages)).not.toContain('SECRET REASONING')
  })

  test('emits an error event when the model fails', async () => {
    const response = await stream({ message: 'fail' })
    const events = await readEvents(response)

    expect(response.status).toBe(200)
    expect(events).toContainEqual({ type: 'error', error: 'Error while generating response: Mock error injected', resumeId: expect.any(String) })
    expect(events.some((e) => e.type === 'usage')).toBe(false)
    expect(incrementUsage).not.toHaveBeenCalled()
    expect(recordModelUsage).not.toHaveBeenCalled()
  })

  test('a failed run continues from the step that failed, without running its finished tool calls again', async () => {
    const message = `${MOCK_FLAKY_PREFIX} resume-test`
    const failed = await readEvents(await stream({ message }))
    const error = failed.find((e) => e.type === 'error')
    expect(failed.some((e) => e.type === 'subagent.start')).toBe(true)
    // The subagent finished before the failing model call, even if the stream lost its end: it is emitted before the error
    const subagentEnd = failed.findIndex((e) => e.type === 'subagent.end' && e.status === 'ok')
    expect(subagentEnd).toBeGreaterThan(-1)
    expect(subagentEnd).toBeLessThan(failed.findIndex((e) => e.type === 'error'))
    expect(error).toEqual({ type: 'error', error: `Error while generating response: ${MOCK_FLAKY_ERROR}`, resumeId: expect.any(String) })

    // The failed run is in Redis, not only in this server, so the other server instance can continue it too
    expect([...fakeRedisStore.keys()]).toEqual([expect.stringMatching(/^failed-agent-run:/)])
    clearLocalRuns()

    const resumeRunId = error?.type === 'error' ? error.resumeId : undefined
    const resumed = await readEvents(await stream({ message, resumeRunId }))

    expect(resumed[0]).toEqual({ type: 'resumed', pendingCallIds: [] })
    expect(resumed.some((e) => e.type === 'subagent.start' || e.type === 'tool.start')).toBe(false)
    expect(textOf(resumed)).toContain('Ok! Got some great results from that mock tool call!')
    expect(resumed.some((e) => e.type === 'error')).toBe(false)

    // A run can be continued once: the same id again starts over.
    const again = await readEvents(await stream({ message, resumeRunId }))
    expect(again.some((e) => e.type === 'resumed')).toBe(false)
    expect(again.some((e) => e.type === 'subagent.start')).toBe(true)
  })

  test('an unknown resume id starts the run over', async () => {
    const events = await readEvents(await stream({ message: 'say hello', resumeRunId: 'no-such-run' }))

    expect(events.some((e) => e.type === 'resumed')).toBe(false)
    expect(textOf(events)).toBe('hello')
  })

  test('shows the content-filter explanation as the answer', async () => {
    const filtered = Object.assign(new Error('filtered'), { code: 'content_filter', error: { message: 'Blocked by the content filter.' } })
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks').mockImplementation(async function* () {
      yield* []
      throw filtered
    })

    const events = await readEvents(await stream({ message: 'say something bad' }))
    spy.mockRestore()

    expect(events).toContainEqual({ type: 'text.delta', path: [], text: 'Blocked by the content filter.' })
    expect(events.some((e) => e.type === 'error')).toBe(false)
  })

  test('returns warnings instead of a stream when the message uses much of the budget', async () => {
    vi.mocked(getUserTokenLimit).mockResolvedValue(50)

    const response = await stream({ message: 'say hello world' })

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ warnings: [expect.objectContaining({ warningType: 'usage' })] })
  })

  test('refuses when the weekly usage limit is reached', async () => {
    vi.mocked(getUsage).mockResolvedValue(100_000)

    const response = await stream()

    expect(response.status).toBe(403)
  })

  test('still chats at the weekly usage limit as an admin', async () => {
    currentUser = { id: 'admin-1', isAdmin: true }
    vi.mocked(getUsage).mockResolvedValue(100_000)

    const response = await stream()

    expect(response.status).toBe(200)
    expect(textOf(await readEvents(response))).toBe('hello world')
  })

  test('chats with a UNIVERSITY prompt', async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('UNIVERSITY', { language: 'fi' }))

    const response = await stream({ promptId: 'prompt-1' })

    expect(response.status).toBe(200)
    expect(textOf(await readEvents(response))).toBe('hello world')
  })

  test('refuses to chat with a TEMPLATE prompt', async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('TEMPLATE'))

    const response = await stream({ promptId: 'prompt-1' })

    expect(response.status).toBe(403)
  })

  test("refuses someone else's PERSONAL prompt", async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('PERSONAL', { userId: 'someone-else' }))

    const response = await stream({ promptId: 'prompt-1' })

    expect(response.status).toBe(404)
  })
})

const course = (overrides = {}) =>
  ({
    id: 'ci-1',
    name: { fi: 'Kurssi' },
    activated: true,
    activityPeriod: { startDate: '2020-01-01', endDate: '2099-01-01' },
    usageLimit: 10,
    saveDiscussions: false,
    ...overrides,
  }) as any

const expired = { activityPeriod: { startDate: '2020-01-01', endDate: '2020-06-01' } }

const givenCourse = (overrides = {}, membership: Parameters<typeof setMembership>[0] = { enrolled: true }) => {
  setMembership(membership)
  vi.mocked(ChatInstance.findOne).mockResolvedValue(course(overrides))
  vi.mocked(UserChatInstanceUsage.findOrCreate).mockResolvedValue([{}, false] as any)
  vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('CHAT_INSTANCE'))
}

describe('POST /ai/v4/stream in a course', () => {
  test('charges the course budget and records prompt usage', async () => {
    givenCourse()

    const response = await stream({ promptId: 'prompt-1', courseId: 'course-1' })
    await response.text()

    expect(response.status).toBe(200)
    expect(incrementCourseUsage).toHaveBeenCalledWith(expect.objectContaining({ id: 'ci-1' }), 0)
    expect(PromptUsage.create).toHaveBeenCalledWith(expect.objectContaining({ chatInstanceId: 'ci-1', promptId: 'prompt-1', userId: 'user-1' }))
    expect(incrementUsage).not.toHaveBeenCalled()
  })

  test("records the usage by model for the user and the user's usage row of the course", async () => {
    givenCourse()
    vi.mocked(UserChatInstanceUsage.findOrCreate).mockResolvedValue([{ id: 'usage-1' }, false] as any)

    await (await stream({ promptId: 'prompt-1', courseId: 'course-1' })).text()

    expect(recordModelUsage).toHaveBeenCalledWith({
      userId: 'user-1',
      courseUsageId: 'usage-1',
      usage: { mock: { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 } },
    })
  })

  test('saves the discussion when the course saves discussions', async () => {
    givenCourse({ saveDiscussions: true })

    await (await stream({ message: 'say saved answer', promptId: 'prompt-1', courseId: 'course-1' })).text()

    expect(Discussion.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', courseId: 'course-1', response: 'saved answer' }))
  })

  test('saves earlier answers in the discussion as text, as the model got them', async () => {
    givenCourse({ saveDiscussions: true })
    const history = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', parts: [{ type: 'text', text: 'Hello!' }] },
    ]

    await (await stream({ message: 'say bye', promptId: 'prompt-1', courseId: 'course-1', history })).text()

    const { metadata } = vi.mocked(Discussion.create).mock.calls[0][0] as unknown as { metadata: { chatMessages: unknown[] } }
    expect(metadata.chatMessages).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'say bye' },
    ])
  })

  test('refuses an outsider', async () => {
    currentUser = { id: 'outsider-1', isAdmin: false }
    givenCourse({}, {})

    const response = await stream({ promptId: 'prompt-1', courseId: 'course-1' })

    expect(response.status).toBe(403)
  })

  test('refuses a student when the course has ended', async () => {
    givenCourse(expired)

    const response = await stream({ promptId: 'prompt-1', courseId: 'course-1' })

    expect(response.status).toBe(403)
  })

  test('refuses a student when the course has not started', async () => {
    givenCourse({ activityPeriod: { startDate: '2099-01-01', endDate: '2099-06-01' } })

    const response = await stream({ promptId: 'prompt-1', courseId: 'course-1' })

    expect(response.status).toBe(403)
  })

  test('refuses a student when the course chat is not activated', async () => {
    givenCourse({ activated: false })

    const response = await stream({ promptId: 'prompt-1', courseId: 'course-1' })

    expect(response.status).toBe(403)
  })

  test('lets a responsible teacher chat in a course that has ended or is not activated', async () => {
    currentUser = { id: 'teacher-1', isAdmin: false }

    givenCourse(expired, { responsible: true })
    const ended = await stream({ promptId: 'prompt-1', courseId: 'course-1' })
    await ended.text()
    expect(ended.status).toBe(200)

    givenCourse({ activated: false }, { responsible: true })
    const notActivated = await stream({ promptId: 'prompt-1', courseId: 'course-1' })
    await notActivated.text()
    expect(notActivated.status).toBe(200)
  })

  test('lets an admin chat in a course that is neither activated nor running', async () => {
    currentUser = { id: 'admin-1', isAdmin: true }
    givenCourse({ ...expired, activated: false }, {})

    const response = await stream({ promptId: 'prompt-1', courseId: 'course-1' })
    await response.text()

    expect(response.status).toBe(200)
  })
})

describe('POST /ai/v4/stream with the mock subagent', () => {
  const SUB = 'mock_subagent_id'

  test("nests the subagent's text and tool events under its call id, between its start and end", async () => {
    const events = await readEvents(await stream({ message: 'subagent' }))
    const withoutKeepAlive = events.filter((e) => e.type !== 'processing' && e.type !== 'usage')

    expect(withoutKeepAlive).toEqual([
      { type: 'subagent.start', path: [], callId: SUB, name: 'mock_subagent', task: 'Find the mock facts' },
      { type: 'text.delta', path: [SUB], text: 'Let me look that up.' },
      { type: 'tool.start', path: [SUB], callId: 'mock_lookup_id', name: 'mock_lookup', input: { query: 'Find the mock facts' } },
      { type: 'tool.end', path: [SUB], callId: 'mock_lookup_id', status: 'ok', result: 'The mock lookup found 42 facts about "Find the mock facts".' },
      { type: 'text.delta', path: [SUB], text: expect.stringContaining('Ok! Got some great results from that mock tool call!') },
      { type: 'subagent.end', path: [], callId: SUB, status: 'ok' },
      { type: 'text.delta', path: [], text: expect.stringContaining('The mock lookup found 42 facts') },
    ])
  })

  test('the subagent task comes from the message after the prefix', async () => {
    const events = await readEvents(await stream({ message: 'subagent count the moons' }))
    expect(events[0]).toMatchObject({ type: 'subagent.start', task: 'count the moons' })
  })

  test('a subagent failing midway ends as an error and the main agent still answers', async () => {
    const events = await readEvents(await stream({ message: 'subagent please fail' }))

    expect(events).toContainEqual(expect.objectContaining({ type: 'tool.end', path: [SUB], callId: 'mock_lookup_id', status: 'ok' }))
    expect(events).toContainEqual({ type: 'subagent.end', path: [], callId: SUB, status: 'error' })
    expect(events.some((e) => e.type === 'error')).toBe(false)
    expect(textOf(events.filter((e) => 'path' in e && e.path.length === 0))).toContain('Ok! Got some great results from that mock tool call!')
  })

  test("charges only the main agent's tokens and logs the subagent's per tool", async () => {
    const meta: Record<string, unknown> = {}
    const emitted: ChatEvent[] = []
    const request = PostStreamSchemaV4.parse({
      options: {
        chatMessages: [{ role: 'user', content: 'subagent' }],
        generationInfo: { model: 'mock', promptInfo: { type: 'custom', systemMessage: 'You are helpful' } },
      },
    })

    await runAgent({
      user: currentUser as any,
      request,
      meta,
      signal: new AbortController().signal,
      onStart: () => {},
      emit: async (event) => void emitted.push(event),
    })

    // The mock subagent reports 12 + 7 tokens for its tool call; the main agent's mock calls report none.
    expect(emitted.at(-1)).toEqual({ type: 'usage', inputTokens: 0, outputTokens: 0 })
    expect(incrementUsage).toHaveBeenCalledWith(currentUser, 0)
    expect(meta).toMatchObject({ tokenCount: 0, modelCalls: 2, toolCalls: JSON.stringify(['mock_subagent']) })
    expect(JSON.parse(meta.subagentUsage as string)).toEqual({
      mock_subagent: { modelCalls: 2, inputTokens: 12, outputTokens: 7, toolCalls: ['mock_lookup'] },
    })
  })

  test('charges and logs the model calls that finished before a run failed', async () => {
    const meta: Record<string, unknown> = {}
    const request = PostStreamSchemaV4.parse({
      options: {
        chatMessages: [{ role: 'user', content: `${MOCK_FLAKY_PREFIX} charge-test` }],
        generationInfo: { model: 'mock', promptInfo: { type: 'custom', systemMessage: 'You are helpful' } },
      },
    })

    await runAgent({ user: currentUser as any, request, meta, signal: new AbortController().signal, onStart: () => {}, emit: async () => {} })

    // The main agent's first call (to the subagent) and the subagent's calls finished; the next main call failed.
    expect(incrementUsage).toHaveBeenCalledWith(currentUser, 0)
    expect(recordModelUsage).toHaveBeenCalledWith({
      userId: 'user-1',
      courseUsageId: undefined,
      usage: { mock: { input: 12, cachedInput: 0, cacheWrite: 0, output: 7 } },
    })
    expect(meta).toMatchObject({ runOutcome: 'failed', modelCalls: 1, tokenCount: 0, toolCalls: JSON.stringify(['mock_subagent']) })
  })

  test("records the subagent's tokens under the subagent's model, apart from the chat model's", async () => {
    // The mock subagent runs on the mock model; pretend it runs on another model to tell the two apart.
    const model = vi.spyOn(mockSubagent, 'model').mockReturnValue('gpt-6-luna')
    try {
      await (await stream({ message: 'subagent' })).text()
    } finally {
      model.mockRestore()
    }

    expect(recordModelUsage).toHaveBeenCalledWith({
      userId: 'user-1',
      courseUsageId: undefined,
      usage: { mock: { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 }, 'gpt-6-luna': { input: 12, cachedInput: 0, cacheWrite: 0, output: 7 } },
    })
    expect(incrementUsage).toHaveBeenCalledWith(currentUser, 0)
  })

  test('sends earlier subagent parts to the model as a summary with an excerpt of its answer', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    const history = [
      { role: 'user', content: 'subagent count the moons' },
      {
        role: 'assistant',
        parts: [
          {
            type: 'subagent',
            callId: 'old',
            name: 'mock_subagent',
            task: 'count the moons',
            status: 'ok',
            parts: [
              { type: 'text', text: 'Let me look that up.' },
              { type: 'tool', callId: 'old_lookup', name: 'mock_lookup', input: { query: 'moons' }, status: 'ok', result: 'SECRET TOOL RESULT' },
              { type: 'text', text: 'There are 95 moons.' },
            ],
          },
          { type: 'text', text: 'Saturn has 95 moons.' },
        ],
      },
    ]

    const response = await stream({ message: 'say thanks', history })
    await response.text()

    const messages = spy.mock.calls[0][0] as { type: string; content: unknown }[]
    spy.mockRestore()
    expect(response.status).toBe(200)
    expect(messages.find((m) => m.type === 'ai')?.content).toBe(
      '[Asked the subagent mock_subagent: "count the moons". It answered (excerpt): "There are 95 moons."]\n\nSaturn has 95 moons.',
    )
    expect(JSON.stringify(messages)).not.toContain('SECRET TOOL RESULT')
  })
})

describe('POST /ai/v4/stream with the mock quiz', () => {
  const quizInput = {
    question: 'Which of these numbers is a prime number?',
    options: [
      { id: 'a', text: '4' },
      { id: 'b', text: '7' },
      { id: 'c', text: '9' },
    ],
    multiSelect: false,
    correct: ['b'],
    explanation: '7 is only divisible by 1 and itself, while 4 = 2 · 2 and 9 = 3 · 3.',
    concept: 'prime numbers',
  }
  const quizHistory = [
    { role: 'user', content: 'quiz' },
    {
      role: 'assistant',
      parts: [
        { type: 'text', text: "Let's check what you remember." },
        {
          type: 'tool',
          callId: 'mock_quiz_id',
          name: 'present_quiz',
          input: quizInput,
          status: 'ok',
          result: { correct: ['b'], explanation: quizInput.explanation },
        },
      ],
    },
  ]

  test('writes a lead-in, shows the quiz with its answer key as the result, and ends the turn there', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    const events = await readEvents(await stream({ message: 'quiz' }))
    const calls = spy.mock.calls.length
    spy.mockRestore()

    expect(events.filter((e) => e.type !== 'processing' && e.type !== 'usage')).toEqual([
      { type: 'text.delta', path: [], text: "Let's check what you remember." },
      { type: 'tool.start', path: [], callId: 'mock_quiz_id', name: 'present_quiz', input: quizInput },
      { type: 'tool.end', path: [], callId: 'mock_quiz_id', status: 'ok', result: { correct: ['b'], explanation: quizInput.explanation } },
    ])
    // returnDirect: the model is not called again after the quiz
    expect(calls).toBe(1)
  })

  test('the quiz instructions are in the system message for the mock model', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    await (await stream({ message: 'say hi' })).text()
    const systemMessages = (spy.mock.calls[0][0] as { type: string; content: unknown }[]).filter((m) => m.type === 'system')
    spy.mockRestore()

    expect(String(systemMessages.at(-1)?.content)).toContain('## Tool: present_quiz\n\nUse present_quiz')
  })

  test("uses the prompt's tools, without adding the mock model's quiz twice or failing on a removed tool", async () => {
    vi.mocked(Prompt.findByPk).mockResolvedValue(savedPrompt('PERSONAL', { tools: [{ name: 'present_quiz' }, { name: 'removed_tool' }] }))
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')

    const events = await readEvents(await stream({ message: 'quiz', promptId: 'prompt-1' }))
    const systemMessages = (spy.mock.calls[0][0] as { type: string; content: unknown }[]).filter((m) => m.type === 'system')
    spy.mockRestore()

    expect(String(systemMessages.at(-1)?.content).match(/## Tool: present_quiz/g)).toHaveLength(1)
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool.start', name: 'present_quiz' }))
  })

  test('a multi-select quiz for `quiz multi`', async () => {
    const events = await readEvents(await stream({ message: 'quiz multi' }))
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool.start', name: 'present_quiz', input: expect.objectContaining({ multiSelect: true }) }))
  })

  test('sends the quiz and the answer to the model as text, and the mock replies deterministically', async () => {
    const spy = vi.spyOn(MockModel.prototype, '_streamResponseChunks')
    const response = await stream({
      message: 'My answer: 4',
      history: quizHistory,
      quizAnswer: { callId: 'mock_quiz_id', selected: ['a'], explanation: 'it looked odd' },
    })
    const events = await readEvents(response)
    const messages = spy.mock.calls[0][0] as { type: string; content: unknown; tool_calls?: unknown[] }[]
    spy.mockRestore()

    expect(response.status).toBe(200)
    expect(messages.find((m) => m.type === 'ai')?.content).toBe(
      [
        "Let's check what you remember.",
        '',
        '[Showed the student a quiz on prime numbers: "Which of these numbers is a prime number?"',
        'Options:',
        '- a) 4',
        '- b) 7 (correct)',
        '- c) 9',
        `Explanation shown after answering: "${quizInput.explanation}"]`,
      ].join('\n'),
    )
    expect(messages.some((m) => m.type === 'tool')).toBe(false)
    expect(messages.at(-1)).toMatchObject({
      type: 'human',
      content: '[Quiz answer]\nSelected: a) 4\nResult: incorrect\nCorrect answer: b) 7\nStudent\'s reasoning: "it looked odd"',
    })
    expect(textOf(events)).toBe('Thanks for answering the quiz! Result: incorrect.')
  })

  test('"I don\'t know" is sent as such', async () => {
    const events = await readEvents(await stream({ message: "I don't know", history: quizHistory, quizAnswer: { callId: 'mock_quiz_id', selected: ['idk'] } }))
    expect(textOf(events)).toBe('Thanks for answering the quiz! Result: did not know.')
  })

  test('the reply fails for an explanation with `fail`, so regenerating the reply can be tested', async () => {
    const events = await readEvents(
      await stream({ message: 'My answer: 7', history: quizHistory, quizAnswer: { callId: 'mock_quiz_id', selected: ['b'], explanation: 'fail please' } }),
    )
    expect(events).toContainEqual({ type: 'error', error: 'Error while generating response: Mock error injected', resumeId: expect.any(String) })
  })

  test('rejects a quiz answer without a selection', async () => {
    const response = await stream({ message: 'x', history: quizHistory, quizAnswer: { callId: 'mock_quiz_id', selected: [] } })
    expect(response.status).toBe(400)
  })
})

describe('POST /ai/v4/stream under USAGE_ENFORCEMENT=cost', () => {
  const budget = { limit: 2.5, base: 2.5, bonuses: [], userBonusPercent: null }

  beforeEach(() => {
    vi.stubEnv('USAGE_ENFORCEMENT', 'cost')
    vi.mocked(getBudgetUsage).mockResolvedValue({ cost: 1, budget })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const overBudget = () => vi.mocked(getBudgetUsage).mockResolvedValue({ cost: 2.5, budget })

  test('chats under the budget, without the token limit checks', async () => {
    const response = await stream()

    expect(response.status).toBe(200)
    expect(textOf(await readEvents(response))).toBe('hello world')
    expect(getBudgetUsage).toHaveBeenCalledWith(currentUser)
    expect(getUsage).not.toHaveBeenCalled()
    expect(getUserTokenLimit).not.toHaveBeenCalled()
  })

  test('refuses at the budget limit on a model that is free under tokens', async () => {
    overBudget()

    const response = await stream({ model: 'gpt-6-luna' })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual(expect.objectContaining({ error: 'Usage limit reached' }))
    expect(recordModelUsage).not.toHaveBeenCalled()
  })

  test('refuses at the budget limit in a course chat, whatever the course token limit', async () => {
    givenCourse({ usageLimit: 10_000_000 })
    overBudget()

    const response = await stream({ promptId: 'prompt-1', courseId: 'course-1' })

    expect(response.status).toBe(403)
  })

  test('still chats at the budget limit as an admin', async () => {
    currentUser = { id: 'admin-1', isAdmin: true }
    overBudget()

    const response = await stream()

    expect(response.status).toBe(200)
    expect(textOf(await readEvents(response))).toBe('hello world')
  })

  test('warns when the input is estimated to cost over 10% of the budget, also on a model free under tokens', async () => {
    vi.mocked(getBudgetUsage).mockResolvedValue({ cost: 0, budget: { ...budget, limit: 0.000_001 } })

    const response = await stream({ model: 'gpt-6-luna' })

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ warnings: [expect.objectContaining({ warningType: 'usage' })] })
  })
})

describe('POST /ai/v4/stream feature events', () => {
  const quotes = [{ kind: 'text', path: 'Course/notes.md', text: 'An eigenvector keeps its direction.' }]
  const recorded = () => vi.mocked(recordFeatureEvent).mock.calls.map(([event]) => event)

  test('records a chat send for a plain message', async () => {
    await (await stream({ message: 'say hello' })).text()

    expect(recorded()).toEqual([{ feature: 'chat', action: 'send' }])
  })

  test('records the quote event of the last user message only', async () => {
    const history = [
      { role: 'user', content: 'earlier', quotes },
      { role: 'assistant', content: 'earlier answer' },
    ]

    await (await stream({ message: 'say hello', history })).text()

    expect(recorded()).toEqual([{ feature: 'chat', action: 'send' }])
  })

  test('records ask_sent for quotes without a quick action', async () => {
    await (await stream({ message: 'say hello', quotes })).text()

    expect(recorded()).toEqual([
      { feature: 'chat', action: 'send' },
      { feature: 'quote', action: 'ask_sent' },
    ])
  })

  test('records the quick action of a quote', async () => {
    await (await stream({ message: 'say hello', quotes, quickAction: 'summarize' })).text()

    expect(recorded()).toEqual([
      { feature: 'chat', action: 'send' },
      { feature: 'quote', action: 'summarize' },
    ])
  })

  test('records nothing for a resumed run', async () => {
    const message = `${MOCK_FLAKY_PREFIX} feature-events`
    const error = (await readEvents(await stream({ message }))).find((e) => e.type === 'error')
    const resumeRunId = error?.type === 'error' ? error.resumeId : undefined
    vi.mocked(recordFeatureEvent).mockClear()

    const resumed = await readEvents(await stream({ message, resumeRunId }))

    expect(resumed[0]).toEqual({ type: 'resumed', pendingCallIds: [] })
    expect(recordFeatureEvent).not.toHaveBeenCalled()
  })

  test('records nothing for a retry whose run is gone and starts over', async () => {
    await (await stream({ message: 'say hello', resumeRunId: 'no-such-run' })).text()

    expect(recordFeatureEvent).not.toHaveBeenCalled()
  })

  test('records nothing for an invalid model', async () => {
    const response = await stream({ model: 'no-such-model' })

    expect(response.status).toBe(400)
    expect(recordFeatureEvent).not.toHaveBeenCalled()
  })

  test('records nothing when the usage limit is reached', async () => {
    vi.mocked(getUsage).mockResolvedValue(100_000)

    const response = await stream()

    expect(response.status).toBe(403)
    expect(recordFeatureEvent).not.toHaveBeenCalled()
  })
})
