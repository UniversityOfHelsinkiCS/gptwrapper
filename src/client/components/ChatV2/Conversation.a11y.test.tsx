import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { createRef, StrictMode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('../../../config', () => ({ ValidModelNameSchema: { parse: (v: unknown) => v } }))
vi.mock('react-syntax-highlighter', () => ({ PrismAsync: () => null }))
vi.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({ oneDark: {} }))
vi.mock('../../util/featureEvents', () => ({ trackFeatureEvent: vi.fn() }))

import type { AssistantPart } from '../../../shared/agentChat'
import { type ClientChatMessage, migrateMessages, parseStoredMessages, serializeMessages } from './messages'
import { oldFormatMessages } from './__fixtures__/oldFormatMessages'
import en from '../../locales/en.json'
import Conversation from './Conversation'
import type { QuizSelection } from './tools/quizAnswerContext'
import { createMemoryStore } from '../../util/myFiles/memoryStore'
import type { MyFilesStore } from '../../util/myFiles/store'
import { MyFilesStoreProvider } from '../MyFiles/MyFilesStoreContext'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    resources: { en },
    lng: 'en',
    fallbackLng: 'en',
    defaultNS: 'common',
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const RESPONSE_TEXT = 'The capital of Finland is Helsinki.'

type Props = { messages: ClientChatMessage[]; completion: string; isStreaming: boolean; endState?: 'none' | 'canceled' | 'error' }

// Stable references: Conversation memoizes on `parts`
const partsCache = new Map<string, AssistantPart[]>()
const textParts = (text: string): AssistantPart[] => {
  if (!text) return []
  if (!partsCache.has(text)) partsCache.set(text, [{ type: 'text', text }])
  return partsCache.get(text)!
}

/** With `store`, My files is that store; without it, whatever the browser has (none in jsdom). */
const conversationProps = ({ completion, store, ...props }: Props & { store?: MyFilesStore }) => {
  const conversation = (
    <Conversation
      endState="none"
      {...props}
      streamingParts={textParts(completion)}
      isMobile={false}
      latestResponseIndex={props.messages.length - 1}
      latestResponseRef={createRef<HTMLDivElement>()}
    />
  )
  return (
    <StrictMode>
      <I18nextProvider i18n={i18n}>{store ? <MyFilesStoreProvider store={store}>{conversation}</MyFilesStoreProvider> : conversation}</I18nextProvider>
    </StrictMode>
  )
}

const renderConversation = (props: Props & { store?: MyFilesStore }) => render(conversationProps(props))

const userTurn: ClientChatMessage[] = [{ role: 'user', content: 'What is the capital of Finland?' }]

describe('Conversation streaming accessibility', () => {
  test('marks the streaming assistant message as aria-busy', () => {
    renderConversation({ messages: userTurn, completion: RESPONSE_TEXT, isStreaming: true })

    expect(screen.getByTestId('assistant-message').getAttribute('aria-busy')).toBe('true')
  })

  test('a completed assistant message is no longer aria-busy', () => {
    renderConversation({
      messages: [...userTurn, { role: 'assistant', parts: textParts(RESPONSE_TEXT) }],
      completion: '',
      isStreaming: false,
    })

    expect(screen.getByTestId('assistant-message').getAttribute('aria-busy')).not.toBe('true')
  })

  test('the live region announces state, never the response content', () => {
    const { rerender } = renderConversation({ messages: userTurn, completion: '', isStreaming: true })
    const region = () => screen.getByTestId('stream-status-announcer')

    expect(region().textContent).toBe('Processing the request.')

    rerender(conversationProps({ messages: userTurn, completion: RESPONSE_TEXT, isStreaming: true }))
    expect(region().textContent).toBe('Generating a response.')
    expect(region().textContent).not.toContain('The capital of Finland is Helsinki.')

    // The response is rendered on the page, but outside the live region.
    expect(screen.getByTestId('assistant-message').textContent).toContain('The capital of Finland is Helsinki.')

    rerender(
      conversationProps({
        messages: [...userTurn, { role: 'assistant', parts: textParts(RESPONSE_TEXT) }],
        completion: '',
        isStreaming: false,
      }),
    )
    expect(region().textContent).toBe('The response is ready.')
    expect(region().textContent).not.toContain('The capital of Finland is Helsinki.')
  })

  test('token-by-token completion updates do not change the live region text', () => {
    const { rerender } = renderConversation({ messages: userTurn, completion: 'The', isStreaming: true })
    const region = () => screen.getByTestId('stream-status-announcer')

    const seen = new Set<string>()
    for (const partial of ['The capital', 'The capital of', 'The capital of Finland', RESPONSE_TEXT]) {
      rerender(conversationProps({ messages: userTurn, completion: partial, isStreaming: true }))
      seen.add(region().textContent ?? '')
    }

    expect([...seen]).toEqual(['Generating a response.'])
  })

  test('does not announce anything for an idle conversation', () => {
    renderConversation({ messages: [], completion: '', isStreaming: false })

    expect(screen.getByTestId('stream-status-announcer').textContent).toBe('')
  })

  test('announces that generation was canceled when the user stops it', () => {
    const { rerender } = renderConversation({ messages: userTurn, completion: RESPONSE_TEXT, isStreaming: true })

    rerender(conversationProps({ messages: userTurn, completion: '', isStreaming: false, endState: 'canceled' }))

    expect(screen.getByTestId('stream-status-announcer').textContent).toBe('Response generation was canceled.')
  })

  test('announces that generation failed when the request errors out', () => {
    const { rerender } = renderConversation({ messages: userTurn, completion: RESPONSE_TEXT, isStreaming: true })

    rerender(conversationProps({ messages: userTurn, completion: '', isStreaming: false, endState: 'error' }))

    expect(screen.getByTestId('stream-status-announcer').textContent).toBe('Generating a response failed.')
  })
})

describe('old saved conversations', () => {
  test('a migrated message with RAG tool calls shows its Sources button', () => {
    const messages = migrateMessages(oldFormatMessages)
    renderConversation({ messages, completion: '', isStreaming: false })

    expect(screen.getAllByTestId('file-search-sources')).toHaveLength(1)
    expect(screen.getByText('Found it in the lecture notes.')).toBeTruthy()
  })
})

describe('tool parts', () => {
  const answer: ClientChatMessage = {
    role: 'assistant',
    parts: [
      { type: 'tool', callId: 'c1', name: 'document_search', input: { query: 'exam date' }, status: 'ok', result: { files: [{ fileName: 'syllabus.pdf' }] } },
      { type: 'tool', callId: 'c2', name: 'document_search', input: { query: 'exam hall' }, status: 'ok', result: { files: [] } },
      { type: 'text', text: 'The exam is on 12 December.' },
    ],
  }

  test('render in their place in the answer, as labelled groups, followed by one Sources button', () => {
    renderConversation({ messages: [...userTurn, answer], completion: '', isStreaming: false })

    const message = screen.getByTestId('assistant-message')
    // Consecutive tool parts are folded into one activity group, closed by default
    const toggle = screen.getByRole('button', { name: '2 steps' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('group', { name: 'Source material search' })).toBeNull()

    fireEvent.click(toggle)

    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-controls')).toBe(screen.getByTestId('activity-content').id)
    const groups = screen.getAllByRole('group', { name: 'Source material search' })
    expect(groups.map((group) => group.textContent)).toEqual([
      'Searched the source material for “exam date”',
      'Nothing found in the source material for “exam hall”',
    ])
    // Tool parts come before the text that followed them
    const text = screen.getByText('The exam is on 12 December.')
    expect(groups.every((group) => group.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(message.querySelectorAll('[data-testid="file-search-sources"]')).toHaveLength(1)
  })

  test('a running search says so, and an unknown tool gets a generic label', () => {
    const parts: AssistantPart[] = [
      { type: 'tool', callId: 'c1', name: 'document_search', input: { query: 'exam' }, status: 'running' },
      { type: 'tool', callId: 'c2', name: 'some_new_tool', input: {}, status: 'error', result: 'boom' },
    ]
    render(
      <I18nextProvider i18n={i18n}>
        <Conversation
          endState="none"
          messages={userTurn}
          streamingParts={parts}
          isStreaming
          isMobile={false}
          latestResponseIndex={null}
          latestResponseRef={createRef<HTMLDivElement>()}
        />
      </I18nextProvider>,
    )

    // While the group runs, closed it shows its latest part
    const toggle = screen.getByRole('button', { name: 'Working… (2 steps)' })
    expect(screen.queryByRole('group', { name: 'Source material search' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Tool some_new_tool' }).textContent).toBe('The tool some_new_tool failed')

    fireEvent.click(toggle)

    expect(screen.getByRole('group', { name: 'Source material search' }).textContent).toBe('Searching the source material for “exam”…')
    expect(screen.getByRole('group', { name: 'Tool some_new_tool' }).textContent).toBe('The tool some_new_tool failed')
  })

  test('a finished group with a failed part says so', () => {
    const failedAnswer: ClientChatMessage = {
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Let me search.', durationMs: 2000 },
        { type: 'tool', callId: 'c1', name: 'document_search', input: { query: 'exam' }, status: 'ok', result: { files: [] } },
        { type: 'tool', callId: 'c2', name: 'some_new_tool', input: {}, status: 'error', result: 'boom' },
        { type: 'text', text: 'Done.' },
      ],
    }
    renderConversation({ messages: [...userTurn, failedAnswer], completion: '', isStreaming: false })

    expect(screen.getByTestId('activity-group').getAttribute('data-activity-status')).toBe('error')
    expect(screen.getByRole('button', { name: '3 steps (1 failed)' })).toBeTruthy()
    expect(screen.queryByTestId('activity-latest')).toBeNull()
    expect(screen.queryByTestId('thinking-block')).toBeNull()
  })
})

describe('subagent parts', () => {
  const answer: ClientChatMessage = {
    role: 'assistant',
    parts: [
      {
        type: 'subagent',
        callId: 's1',
        name: 'mock_subagent',
        task: 'Find the mock facts',
        status: 'ok',
        parts: [
          { type: 'text', text: 'Let me look that up.' },
          { type: 'tool', callId: 'c1', name: 'mock_lookup', input: { query: 'facts' }, status: 'ok', result: 'found' },
          { type: 'text', text: 'Found **42** facts.' },
        ],
      },
      { type: 'text', text: 'There are 42 facts.' },
    ],
  }

  test('show a card with name, status and task, collapsed by default, before the text that followed', () => {
    renderConversation({ messages: [...userTurn, answer], completion: '', isStreaming: false })

    const toggle = screen.getByRole('button', { name: 'Subagent mock_subagent finished' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.hasAttribute('aria-controls')).toBe(false)
    expect(document.getElementById(toggle.getAttribute('aria-describedby')!)?.textContent).toBe('Task: Find the mock facts')
    expect(screen.queryByText('Let me look that up.')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Tool mock_lookup' })).toBeNull()

    const card = screen.getByTestId('subagent-card')
    expect(card.compareDocumentPosition(screen.getByText('There are 42 facts.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("open to show the subagent's own text and tool parts, rendered like an answer's", () => {
    renderConversation({ messages: [...userTurn, answer], completion: '', isStreaming: false })
    const toggle = screen.getByRole('button', { name: 'Subagent mock_subagent finished' })

    fireEvent.click(toggle)

    const content = screen.getByTestId('subagent-content')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-controls')).toBe(content.id)
    expect(content.textContent).toContain('Let me look that up.')
    expect(content.querySelector('strong')?.textContent).toBe('42')
    expect(screen.getByRole('group', { name: 'Tool mock_lookup' }).textContent).toBe('Used the tool mock_lookup')
  })

  test('a running and a failed subagent say so', () => {
    const parts: AssistantPart[] = [
      { type: 'subagent', callId: 's1', name: 'reader', task: 'Read it', status: 'error', parts: [] },
      { type: 'subagent', callId: 's2', name: 'searcher', task: '', status: 'running', parts: [] },
    ]
    render(
      <I18nextProvider i18n={i18n}>
        <Conversation
          endState="none"
          messages={userTurn}
          streamingParts={parts}
          isStreaming
          isMobile={false}
          latestResponseIndex={null}
          latestResponseRef={createRef<HTMLDivElement>()}
        />
      </I18nextProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Working… (2 steps)' }))

    expect(screen.getByRole('button', { name: 'Subagent reader failed' })).toBeTruthy()
    const running = screen.getByRole('button', { name: 'Subagent searcher is working…' })
    expect(running.getAttribute('aria-expanded')).toBe('false')
    expect(running.hasAttribute('aria-describedby')).toBe(false)
  })
})

describe('quiz parts', () => {
  const quizInput = {
    question: 'Which of these is a prime number?',
    options: [
      { id: 'a', text: '4' },
      { id: 'b', text: '7' },
    ],
    multiSelect: false,
    correct: ['b'],
    explanation: 'Seven has no other divisors.',
  }
  const quizMessage: ClientChatMessage = {
    role: 'assistant',
    parts: [
      { type: 'text', text: "Let's check." },
      { type: 'tool', callId: 'q1', name: 'present_quiz', input: quizInput, status: 'ok', result: { correct: ['b'], explanation: quizInput.explanation } },
    ],
  }
  const quizTurn: ClientChatMessage[] = [{ role: 'user', content: 'quiz' }, quizMessage]
  const answerMessage: ClientChatMessage = { role: 'user', content: 'My answer: 7', quizAnswer: { callId: 'q1', selected: ['b'] } }

  type QuizProps = { isStreaming?: boolean; quizSelection?: QuizSelection | null; onQuizSelect?: (selection: QuizSelection) => void; onQuizSubmit?: () => void }
  const renderWith = (messages: ClientChatMessage[], { isStreaming = false, ...quizProps }: QuizProps = {}) =>
    render(
      <I18nextProvider i18n={i18n}>
        <Conversation
          endState="none"
          messages={messages}
          streamingParts={[]}
          isStreaming={isStreaming}
          isMobile={false}
          {...quizProps}
          latestResponseIndex={null}
          latestResponseRef={createRef<HTMLDivElement>()}
        />
      </I18nextProvider>,
    )

  const openQuizProps = () => ({ onQuizSelect: vi.fn(), onQuizSubmit: vi.fn() })

  test('a quiz after tool calls is not folded into their activity group', () => {
    const searches: AssistantPart[] = [
      { type: 'tool', callId: 'c1', name: 'document_search', input: { query: 'primes' }, status: 'ok', result: { files: [] } },
      { type: 'tool', callId: 'c2', name: 'document_search', input: { query: 'divisors' }, status: 'ok', result: { files: [] } },
    ]
    renderWith(
      [
        { role: 'user', content: 'quiz' },
        { ...quizMessage, parts: [...searches, quizMessage.parts[1]] },
      ],
      openQuizProps(),
    )

    expect(screen.getByRole('button', { name: '2 steps' })).toBeTruthy()
    expect(screen.getByTestId('activity-group').contains(screen.getByTestId('quiz-card'))).toBe(false)
  })

  test('picking an option in the latest answer reports the selection, and Submit sends it', () => {
    const props = openQuizProps()
    const { rerender } = renderWith(quizTurn, props)

    expect(screen.getByTestId('quiz-card').getAttribute('data-quiz-state')).toBe('open')
    fireEvent.click(screen.getByRole('radio', { name: '7' }))
    expect(props.onQuizSelect).toHaveBeenCalledWith({ callId: 'q1', selected: ['b'] })

    rerender(
      <I18nextProvider i18n={i18n}>
        <Conversation
          endState="none"
          messages={quizTurn}
          streamingParts={[]}
          isStreaming={false}
          isMobile={false}
          {...props}
          quizSelection={{ callId: 'q1', selected: ['b'] }}
          latestResponseIndex={null}
          latestResponseRef={createRef<HTMLDivElement>()}
        />
      </I18nextProvider>,
    )
    expect((screen.getByRole('radio', { name: '7' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }))
    expect(props.onQuizSubmit).toHaveBeenCalledTimes(1)
  })

  test('cannot be answered while a response streams', () => {
    renderWith(quizTurn, { isStreaming: true, quizSelection: { callId: 'q1', selected: ['b'] }, ...openQuizProps() })
    expect(screen.getByTestId('quiz-card').getAttribute('data-quiz-state')).toBe('waiting')
    expect((screen.getByRole('radio', { name: '7' }) as HTMLInputElement).checked).toBe(false)
    expect(screen.queryByRole('button', { name: 'Submit answer' })).toBeNull()
  })

  test('the answer message after it keeps the quiz answered, also after a reload from localStorage', () => {
    const stored = parseStoredMessages(serializeMessages([...quizTurn, answerMessage]))
    expect(stored[2]).toEqual(answerMessage)

    renderWith(stored, openQuizProps())
    expect(screen.getByTestId('quiz-card').getAttribute('data-quiz-state')).toBe('answered')
    expect(screen.getByTestId('quiz-result').getAttribute('data-quiz-outcome')).toBe('correct')
    expect((screen.getByRole('radio', { name: /^7/ }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByText('My answer: 7')).toBeNull()
  })

  test('a quiz the student went past without answering is closed', () => {
    renderWith([...quizTurn, { role: 'user', content: 'never mind' }], openQuizProps())
    expect(screen.getByTestId('quiz-card').getAttribute('data-quiz-state')).toBe('closed')
  })

  test('a regenerated quiz with the same call id is a new, open quiz', () => {
    // The mock model always uses the same call id: only the message right after a quiz answers it
    renderWith(
      [...quizTurn, answerMessage, { role: 'assistant', parts: [{ type: 'text', text: 'Right!' }] }, { role: 'user', content: 'quiz' }, quizMessage],
      openQuizProps(),
    )
    expect(screen.getAllByTestId('quiz-card').map((card) => card.getAttribute('data-quiz-state'))).toEqual(['answered', 'open'])
  })
})

describe('Conversation quotes', () => {
  test('shows the quote card above the text of the user message', () => {
    const messages: ClientChatMessage[] = [
      { role: 'user', content: 'What does this mean?', quotes: [{ kind: 'text', path: 'Course/notes.md', heading: 'Week 3', text: 'Quoted text' }] },
    ]
    renderConversation({ messages, completion: '', isStreaming: false })

    const userMessage = screen.getByTestId('user-message')
    const card = screen.getByTestId('quote-card')
    expect(userMessage.contains(card)).toBe(true)
    expect(screen.getByTestId('quote-card-source').textContent).toBe('📄 notes.md · Week 3')
    // The card comes before the question in the bubble.
    const text = userMessage.textContent!
    expect(text.indexOf('Quoted text')).toBeLessThan(text.indexOf('What does this mean?'))
  })
})

describe('links to output files in the answer', () => {
  const answerWithLink = (text: string, path = 'Outputs/kello.html'): ClientChatMessage => ({
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        callId: 'w1',
        name: 'write_file',
        input: { path },
        status: 'ok',
        result: { tool: 'write_file', path, bytes: 3, created: true },
      },
      { type: 'text', text },
    ],
  })

  const renderWithStore = async (text: string, fileContent?: string, path = 'Outputs/kello.html') => {
    const store = createMemoryStore()
    if (fileContent !== undefined) await store.write(path, fileContent)
    renderConversation({ messages: [...userTurn, answerWithLink(text, path)], completion: '', isStreaming: false, store })
  }

  test('a sandbox: link to a written file downloads it like the button, with no space added after it', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob-url')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await renderWithStore('Done! [Download the page](sandbox:/mnt/data/kello.html).', 'abc')

    const link = screen.getByTestId('output-file-link')
    expect(link.tagName).toBe('BUTTON')
    expect(link.closest('p')?.textContent).toBe('Done! Download the page.')

    await act(async () => {
      fireEvent.click(link)
    })
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(await (createObjectURL.mock.calls[0][0] as Blob).text()).toBe('abc')
  })

  test('says when the linked file is no longer in My files', async () => {
    await renderWithStore('[kello.html](Outputs/kello.html)')

    await act(async () => {
      fireEvent.click(screen.getByTestId('output-file-link'))
    })
    await waitFor(() => expect(screen.getAllByText('kello.html is no longer in My files.')).toHaveLength(1))
  })

  test('a javascript: link that mentions Outputs/ gets the clean path, not the script', async () => {
    await renderWithStore('[x](javascript:alert(1)//Outputs/kello.html)')

    expect(document.querySelector('a[href^="javascript"]')).toBeNull()
    expect(screen.getByTestId('output-file-link').tagName).toBe('BUTTON')
  })

  test('an embedded output image is shown from My files as a data URL', async () => {
    await renderWithStore('![Bar chart](sandbox:/mnt/data/chart.svg)', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'Outputs/chart.svg')

    const image = await screen.findByTestId('output-image')
    expect(image.getAttribute('src')?.startsWith('data:image/svg+xml')).toBe(true)
    expect(image.getAttribute('alt')).toBe('Bar chart')
  })

  test('an embedded output image that is gone shows its alt text', async () => {
    await renderWithStore('![Bar chart](Outputs/chart.svg)', undefined, 'Outputs/chart.svg')

    await waitFor(() => expect(screen.getByText('Bar chart')).toBeTruthy())
    expect(document.querySelector('img')).toBeNull()
  })

  test('a written file named in plain text or inline code becomes a download link', async () => {
    await renderWithStore('Saved as Outputs/kello.html. Open `kello.html`, not Outputs/kello.html.bak or `other.html`.', 'abc')

    const links = screen.getAllByTestId('output-file-link')
    expect(links.map((link) => link.textContent)).toEqual(['Outputs/kello.html', 'kello.html'])
    expect(links[1].querySelector('code')).not.toBeNull()
  })

  test('a bare file name in bold becomes a download link, but not inside another path', async () => {
    await renderWithStore('Lataa tiedosto **kello.html** ja avaa se. Not Files/kello.html or my-kello.html.', 'abc')

    const links = screen.getAllByTestId('output-file-link')
    expect(links.map((link) => link.textContent)).toEqual(['kello.html'])
    expect(links[0].closest('strong')).not.toBeNull()
  })

  test('without My files the link is plain text', () => {
    renderConversation({ messages: [...userTurn, answerWithLink('[Download](Outputs/kello.html)')], completion: '', isStreaming: false })

    expect(screen.queryByTestId('output-file-link')).toBeNull()
    expect(screen.getByText('Download').tagName).toBe('P')
  })
})

describe('heading hierarchy', () => {
  const headings = () => screen.getAllByRole('heading').map((el) => [el.tagName, el.textContent])

  test('the conversation is an h2, messages are h3 and headings in an answer nest below them', () => {
    const answer: ClientChatMessage = { role: 'assistant', parts: textParts('# Overview\n\nText\n\n## Details\n\n#### Deep') }
    renderConversation({ messages: [...userTurn, answer], completion: '', isStreaming: false })

    expect(headings()).toEqual([
      ['H2', 'Conversation area'],
      ['H3', 'Your message 1'],
      ['H3', 'Response 1'],
      ['H4', 'Overview'],
      ['H5', 'Details'],
      ['H6', 'Deep'],
    ])
  })

  test('headings keep the look of the level they were written with', () => {
    const answer: ClientChatMessage = { role: 'assistant', parts: textParts('### Algorithms\n\n#### Complexity') }
    renderConversation({ messages: [...userTurn, answer], completion: '', isStreaming: false })

    const algorithms = screen.getByRole('heading', { name: 'Algorithms' })
    expect([algorithms.tagName, algorithms.className]).toEqual(['H4', 'md-h3'])
    const complexity = screen.getByRole('heading', { name: 'Complexity' })
    expect([complexity.tagName, complexity.className]).toEqual(['H5', 'md-h4'])
  })

  test('an empty conversation has no conversation heading', () => {
    renderConversation({ messages: [], completion: '', isStreaming: false })

    expect(screen.queryByRole('heading', { name: 'Conversation' })).toBe(null)
  })
})
