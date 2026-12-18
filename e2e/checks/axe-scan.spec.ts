import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { makeTextPdf } from '../../src/test/pdfFixtures'
import { studentTest as test, teacherTest, adminTest } from '../fixtures'
import { scan, writeAxeReport } from '../axe/axe_utils'
import {
  acceptDisclaimer,
  closeSendPreference,
  openCourseView,
  seedConversations,
  seededConversationId,
  sendChatMessage,
  useMockModel,
} from '../utils/test-helpers'

test.describe('axe wcag scan for global menu', () => {
  test.afterAll(writeAxeReport)

  test('scan first load', async ({ page }, testInfo) => {
    await page.goto('/')
    await acceptDisclaimer(page)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await scan(page, testInfo.title)
  })

  test('scan global menu', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('global-menu-button').click()
    const modal = page.getByRole('menu')
    await expect(modal).toBeVisible()
    await scan(page, testInfo.title)
  })

  test('scan settings modal', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('global-menu-button').click()
    await page.getByRole('menuitem', { name: 'Settings' }).click()
    const modal = page.getByRole('dialog')
    await expect(modal).toBeVisible()
    await expect(page.locator('#basic-menu')).toHaveCount(0)
    await scan(page, testInfo.title)
  })

  test('scan disclaimer modal', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('global-menu-button').click()
    await page.getByRole('menuitem', { name: 'About service' }).click()
    await expect(page.locator('#basic-menu')).toHaveCount(0)
    await scan(page, testInfo.title)
  })
  test('scan feedback modal', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('global-menu-button').click()
    await page.getByRole('menuitem', { name: 'Give feedback' }).click()
    await expect(page.locator('#basic-menu')).toHaveCount(0)
    await scan(page, testInfo.title)
  })

  adminTest('scan api-key modal', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('global-menu-button').click()
    await page.getByRole('menuitem', { name: 'API keys' }).click()
    const modal = page.getByRole('dialog')
    await expect(modal).toBeVisible()
    await expect(page.locator('#basic-menu')).toHaveCount(0)
    await scan(page, testInfo.title)
  })
})

test.describe('axe wcag scan for prompt modal', () => {
  test.afterAll(writeAxeReport)

  test('scan prompt modal', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('choose-prompt-button').click()
    const modal = page.getByRole('dialog')
    await expect(modal).toBeVisible()
    await scan(page, testInfo.title)
  })

  teacherTest('scan course cards', async ({ page }, testInfo) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await page.getByTestId('choose-prompt-button').click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.getByTestId('courses-open').click()
    await expect(page.getByTestId('course-card-test-course')).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await scan(page, testInfo.title)
  })

  for (const tab of ['settings', 'students'] as const) {
    teacherTest(`scan course view ${tab} section`, async ({ page }, testInfo) => {
      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await openCourseView(page)

      await page.getByTestId(`course-view-nav-${tab}`).click()
      await expect(page.getByTestId('course-status-chip')).toBeVisible()
      // the click leaves the pointer on the section button; move it away so that no hover tooltip is part of the scan
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    })
  }

  test('scan course view as a student', async ({ page }, testInfo) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await openCourseView(page)
    await page.mouse.move(0, 0)
    await scan(page, testInfo.title)
  })

  test('scan my prompt creator', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('choose-prompt-button').click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.getByTestId('create-personal-prompt-button').click()
    await expect(page.getByTestId('prompt-name-input')).toBeVisible()
    await scan(page, testInfo.title)
  })

  adminTest('scan prompt creator with tool checkboxes', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('choose-prompt-button').click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.getByTestId('create-personal-prompt-button').click()
    await expect(page.getByTestId('prompt-name-input')).toBeVisible()
    // Check the quiz tool so the checked state is scanned too
    const quizTool = page.getByRole('checkbox', { name: /Quizzes/ })
    await quizTool.check()
    await expect(quizTool).toBeChecked()
    // The click leaves the pointer on the form; make sure no tooltip is open during the scan
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await scan(page, testInfo.title)
  })

  test('scan my prompt editor', async ({ page }, testInfo) => {
    const promptName = `axe-my-prompt-${testInfo.workerIndex}`

    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('choose-prompt-button').click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.getByTestId('create-personal-prompt-button').click()
    await page.getByTestId('prompt-name-input').fill(promptName)
    await page.getByTestId('system-message-input').fill('axe test prompt')
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByTestId(`prompt-preview-title-for-${promptName}`)).toBeVisible()
    await page.getByTestId(`edit-prompt-${promptName}`).click()
    await expect(page.getByTestId('prompt-name-input')).toHaveValue(promptName)
    await scan(page, testInfo.title)
  })
})

test.describe('axe wcag scan for chat', () => {
  test.afterAll(writeAxeReport)

  test('scan chat with prompt', async ({ page }, testInfo) => {
    const promptName = `axe-chat-prompt-${testInfo.workerIndex}`

    await page.goto('/general')
    await acceptDisclaimer(page)

    await page.getByTestId('choose-prompt-button').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByTestId('create-personal-prompt-button').click()
    await page.getByTestId('prompt-name-input').fill(promptName)
    await page.getByTestId('system-message-input').fill('mocktest axe chat prompt')
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByTestId(`prompt-preview-title-for-${promptName}`)).toBeVisible()
    await page.getByTestId('change-to-prompt-button').click()
    await expect(page.getByRole('dialog')).toBeHidden()

    await useMockModel(page)
    await sendChatMessage(page, 'testinen morjens')
    await closeSendPreference(page)

    await expect(page.getByTestId('user-message')).toContainText('testinen morjens')
    await expect(page.getByTestId('assistant-message')).toContainText('mocktest axe chat prompt')
    await scan(page, testInfo.title)
  })

  test('scan a read-only conversation of a course without access', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)

    // The student is not enrolled on `sandbox`
    const id = '00000000-0000-4000-8000-000000000030'
    await page.evaluate((id) => {
      const now = Date.now()
      const entry = {
        id,
        courseId: 'sandbox',
        courseName: 'Sandbox',
        title: 'Old question',
        titleSource: 'user',
        createdAt: now,
        updatedAt: now,
        model: 'gpt-5.1',
        attachedFolders: [],
        tier: 'hot',
      }
      localStorage.setItem('chat-conversations', JSON.stringify({ version: 1, entries: [entry], tombstones: [] }))
      const quiz = {
        question: 'Which is prime?',
        options: [
          { id: 'a', text: '4' },
          { id: 'b', text: '7' },
        ],
        multiSelect: false,
        correct: ['b'],
        explanation: 'Seven.',
      }
      const messages = [
        { role: 'user', content: 'Quiz me' },
        {
          role: 'assistant',
          parts: [
            { type: 'text', text: 'Here is a quiz.' },
            { type: 'tool', callId: 'quiz_1', name: 'present_quiz', input: quiz, status: 'ok', result: { correct: ['b'], explanation: 'Seven.' } },
          ],
        },
      ]
      localStorage.setItem(`chat-conversation-${id}`, JSON.stringify({ value: messages, messagesVersion: 2 }))
    }, id)

    await page.goto(`/sandbox?conversation=${id}`)
    await expect(page.getByTestId('read-only-conversation')).toBeVisible()
    await expect(page.getByTestId('quiz-card')).toHaveAttribute('data-quiz-state', 'closed')
    await scan(page, testInfo.title)
  })

  test('scan chat with the weekly budget used up', async ({ page }, testInfo) => {
    // The dev server enforces tokens; the cost mode status is faked to show the blocked chat box.
    const budget = { limit: 2.5, base: 2.5, bonuses: [] }
    await page.route(/\/api\/users\/status(\/(?!all$)[^/]+)?$/, (route) =>
      route.fulfill({ json: { mode: 'cost', usage: 2.6, limit: 2.5, budget, resetsAt: '2026-11-23T00:01:00.000Z' } }),
    )

    await page.goto('/general')
    await acceptDisclaimer(page)

    await expect(page.getByTestId('budget-used-up')).toBeVisible()
    await page.getByTestId('chat-input').fill('hello')
    await expect(page.getByTestId('send-chat-message')).toBeDisabled()
    await scan(page, testInfo.title)
  })

  test('scan chat with the weekly budget gauge', async ({ page }, testInfo) => {
    // The cost mode status is faked: one budget gauge instead of the per-course token gauges
    const budget = { limit: 5, base: 2.5, bonuses: [{ courseId: 'otm-1', name: { fi: 'Biologia', en: 'Biology', sv: 'Biologi' }, percent: 100 }] }
    await page.route(/\/api\/users\/status(\/(?!all$)[^/]+)?$/, (route) =>
      route.fulfill({ json: { mode: 'cost', usage: 2, limit: 5, budget, resetsAt: '2026-11-23T00:01:00.000Z' } }),
    )

    await page.goto('/general')
    await acceptDisclaimer(page)

    const pill = page.getByRole('button', { name: 'Usage 40% of your weekly budget used' })
    await pill.click()
    const popover = page.getByRole('dialog', { name: 'Your weekly budget' })
    await expect(popover).toContainText('Biology +100%')
    await expect(popover).not.toContainText('€')

    // An open popover is reported as content outside landmarks, so scan with it closed
    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()
    await expect(pill).toBeFocused()
    await page.mouse.move(0, 0)
    await scan(page, testInfo.title)
  })
})

test.describe('axe wcag scan for the conversation list', () => {
  test.afterAll(writeAxeReport)

  // Twelve conversations (the filter shows with more than ten), some of another course (with a course chip), the
  // first one open.
  const openSeeded = async (page: Page) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await seedConversations(
      page,
      Array.from({ length: 12 }, (_, i) => ({
        id: seededConversationId(i + 1),
        courseId: i % 4 === 3 ? 'general' : 'test-course-course-id',
        title: `Seeded conversation ${i + 1}`,
        minutesAgo: i * 60 * 24,
      })),
    )
    await page.goto(`/test-course-course-id?conversation=${seededConversationId(1)}`)
    await expect(page.getByTestId('assistant-message')).toContainText('answer of Seeded conversation 1')
    const list = page.getByTestId('conversation-list')
    await expect(list.getByTestId('conversation-row')).toHaveCount(10)
    await expect(list.getByTestId('conversation-show-more')).toBeVisible()
    return list
  }

  const row = (page: Page, title: string) => page.getByTestId('conversation-list').getByTestId('conversation-row').filter({ hasText: title })

  test('scan the conversation list with the filter and Show more', async ({ page }, testInfo) => {
    const list = await openSeeded(page)
    await page.getByTestId('conversation-list-filter').fill('seeded conversation 1')
    await expect(list.getByTestId('conversation-row')).toHaveCount(4)
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await scan(page, testInfo.title)
  })

  test("scan the conversation list with a conversation's menu open", async ({ page }, testInfo) => {
    await openSeeded(page)
    await row(page, 'Seeded conversation 2').getByTestId('conversation-menu-button').click()
    await expect(page.getByRole('menu')).toBeVisible()
    await expect(page.getByTestId('conversation-rename')).toBeVisible()
    // The open menu is a popover, which MUI renders in a portal outside every landmark (the rest of the page is
    // aria-hidden meanwhile): everything else is checked.
    await scan(page, testInfo.title, { disabledRules: ['region'] })
  })

  test('scan the rename conversation dialog', async ({ page }, testInfo) => {
    await openSeeded(page)
    await row(page, 'Seeded conversation 2').getByTestId('conversation-menu-button').click()
    await page.getByTestId('conversation-rename').click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByTestId('conversation-rename-input')).toHaveValue('Seeded conversation 2')
    await scan(page, testInfo.title)
  })

  test('scan the delete conversation confirmation', async ({ page }, testInfo) => {
    await openSeeded(page)
    await row(page, 'Seeded conversation 2').getByTestId('conversation-menu-button').click()
    await page.getByTestId('conversation-delete').click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toContainText('Seeded conversation 2')
    await expect(page.getByTestId('conversation-delete-confirm')).toBeVisible()
    await scan(page, testInfo.title)
  })

  test('scan the confirmation of deleting all conversations in the settings', async ({ page }, testInfo) => {
    await openSeeded(page)
    await page.getByTestId('global-menu-button').click()
    await page.getByTestId('open-global-settings-button').click()
    const section = page.getByRole('region', { name: 'Conversations' })
    await section.getByTestId('conversations-settings-delete-all').click()
    const confirm = page.getByRole('dialog', { name: 'Delete all conversations?' })
    await expect(confirm).toContainText('12 in total')
    await expect(page.locator('#basic-menu')).toHaveCount(0)
    await scan(page, testInfo.title)
  })
})

test.describe('axe wcag scan for chat with a thinking block', () => {
  test.afterAll(writeAxeReport)

  test('scan chat answer with a collapsed thinking block', async ({ page }, testInfo) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await useMockModel(page)

    // The mock model reasons before answering for `think <answer>`
    await sendChatMessage(page, 'think The answer after thinking.')
    await closeSendPreference(page)

    await expect(page.getByTestId('assistant-message')).toContainText('The answer after thinking.')
    const toggle = page.getByRole('button', { name: /^Thought for \d+ s$/ })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await scan(page, testInfo.title)
  })
})

test.describe('axe wcag scan for chat with a subagent card', () => {
  test.afterAll(writeAxeReport)

  test('scan chat answer with a collapsed subagent card', async ({ page }, testInfo) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await useMockModel(page)

    // The mock model delegates `subagent <task>` to the mock subagent
    await sendChatMessage(page, 'subagent Find the mock facts')
    await closeSendPreference(page)

    await expect(page.getByTestId('assistant-message')).toContainText('The mock lookup found 42 facts')
    const card = page.getByTestId('subagent-card')
    await expect(card).toHaveAttribute('data-subagent-status', 'ok')
    // Collapsed, with no popover or tooltip open during the scan
    await expect(card.getByRole('button', { name: 'Subagent mock_subagent finished' })).toHaveAttribute('aria-expanded', 'false')
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await scan(page, testInfo.title)
  })
})

test.describe('axe wcag scan for chat with a quiz card', () => {
  test.afterAll(writeAxeReport)

  test('scan chat answer with an open quiz card', async ({ page }, testInfo) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await useMockModel(page)

    // The mock model calls present_quiz for `quiz`
    await sendChatMessage(page, 'quiz')
    await closeSendPreference(page)

    const card = page.getByTestId('quiz-card')
    await expect(card).toHaveAttribute('data-quiz-state', 'open')
    await card.getByRole('radio', { name: '7', exact: true }).check()
    // The explanation is written in the chat box, which asks for it once an option is picked
    await page.getByTestId('chat-input').fill('It has no other divisors')
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await scan(page, `${testInfo.title} (open)`)

    await card.getByRole('button', { name: 'Submit answer' }).click()
    await expect(page.getByTestId('assistant-message').nth(1)).toContainText('Thanks for answering the quiz!')
    await expect(card.getByTestId('quiz-result')).toHaveAttribute('data-quiz-outcome', 'correct')
    await expect(card.getByTestId('quiz-explanation')).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await scan(page, `${testInfo.title} (answered)`)
  })
})

teacherTest.describe('axe wcag scan for chat with tool parts', () => {
  teacherTest.afterAll(writeAxeReport)

  teacherTest('scan chat answer with two document searches', async ({ page }, testInfo) => {
    // Creates a RAG prompt, runs a chat turn and scans, which takes close to the default timeout
    teacherTest.slow()
    const promptName = `axe-rag-prompt-${testInfo.workerIndex}`

    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.goto('/test-course-course-id')
    await useMockModel(page)

    await openCourseView(page)
    await page.getByTestId('create-course-prompt-test-course-course-id-button').click()
    await page.getByTestId('prompt-name-input').fill(promptName)
    await page.getByTestId('system-message-input').fill('axe rag prompt')
    await page.getByTestId('rag-select').click()
    await page.getByTestId(`source-material-rag-${testInfo.workerIndex}-teacher`).click()
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByTestId(`prompt-row-${promptName}`).click()
    await page.getByTestId('change-to-prompt-button').click()
    await expect(page.getByTestId('prompt-name').first()).toContainText(promptName)

    // The mock model makes two document_search calls in one turn for `multitool`
    await sendChatMessage(page, 'multitool')
    await closeSendPreference(page)

    await expect(page.getByTestId('assistant-message')).toContainText('Ok! Got some great results from that mock tool call!')
    // Scanned with their activity group open
    await page.getByRole('button', { name: '2 steps' }).click()
    await expect(page.getByRole('group', { name: 'Source material search' })).toHaveCount(2)
    await expect(page.getByTestId('tool-part').first()).toHaveAttribute('data-tool-status', 'ok')
    await scan(page, testInfo.title)
  })
})

adminTest.describe('axe wcag scan for university prompt gallery', () => {
  adminTest.afterAll(writeAxeReport)

  adminTest('scan university prompt gallery', async ({ page }, testInfo) => {
    const headers = { 'x-test-user-index': String(testInfo.workerIndex), 'x-test-user-role': 'admin' }
    const uniPromptName = `axe-uni-prompt-${testInfo.workerIndex}`
    const templateName = `axe-template-${testInfo.workerIndex}`

    const createUniPrompt = async (type: 'UNIVERSITY' | 'TEMPLATE', name: string) => {
      const res = await page.request.post('/api/uniprompts', {
        headers,
        data: { type, published: true, en: { name, userInstructions: `${name} instructions`, systemMessage: 'axe test prompt' } },
      })
      expect(res.status()).toBe(201)
      return (await res.json()).id as string
    }

    const createdIds = [await createUniPrompt('UNIVERSITY', uniPromptName), await createUniPrompt('TEMPLATE', templateName)]

    try {
      await page.goto('/general')
      await acceptDisclaimer(page)
      await page.getByTestId('choose-prompt-button').click()
      await expect(page.getByRole('dialog')).toBeVisible()

      await page.getByTestId('university-prompts-open').click()
      await expect(page.getByTestId('university-prompts-open')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId(`uni-prompt-card-${uniPromptName}`)).toBeVisible()
      await expect(page.getByTestId(`uni-prompt-card-${templateName}`)).toBeVisible()
      await scan(page, testInfo.title)
    } finally {
      for (const id of createdIds) {
        await page.request.delete(`/api/uniprompts/${id}`, { headers })
      }
    }
  })
})

teacherTest.describe('axe wcag scan for source materials', () => {
  teacherTest.afterAll(writeAxeReport)

  teacherTest.beforeEach(async ({ page }) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await page.getByTestId('openSourceMaterialsButton').click()
    await expect(page.getByTestId('createNewRagButton')).toBeVisible()
  })

  const createCollection = async (page: Page, name: string) => {
    await page.getByTestId('createNewRagButton').click()
    await page.getByTestId('ragIndexNameInput').fill(name)
    await page.getByTestId('ragIndexCreateSubmit').press('Enter')
    await expect(page.getByTestId('ragIndexCreateSubmit')).toBeHidden()
    await expect(page.getByTestId('ragIndexDeleteButton')).toBeVisible()
  }

  teacherTest('scan source materials list', async ({ page }, testInfo) => {
    await scan(page, testInfo.title)
  })

  teacherTest('scan source material collection creator', async ({ page }, testInfo) => {
    await page.getByTestId('createNewRagButton').click()
    await expect(page.getByTestId('ragIndexNameInput')).toBeVisible()
    await scan(page, testInfo.title)
  })

  teacherTest('scan source material collection details', async ({ page }, testInfo) => {
    const collectionName = `axe-collection-${testInfo.workerIndex}`

    await createCollection(page, collectionName)
    await expect(page.locator('#ragIndex-name')).toHaveText(collectionName)
    await scan(page, testInfo.title)
  })
})

teacherTest.describe('axe wcag scan for prompt modal previews', () => {
  teacherTest.afterAll(writeAxeReport)

  teacherTest('scan prompt preview', async ({ page }, testInfo) => {
    const promptName = `axe-prompt-${testInfo.workerIndex}`

    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await openCourseView(page)

    await page.getByTestId('create-course-prompt-test-course-course-id-button').click()
    await page.getByTestId('prompt-name-input').fill(promptName)
    await page.getByTestId('system-message-input').fill('axe test prompt')
    await page.getByRole('button', { name: 'Save' }).click()

    await page.getByTestId(`prompt-row-${promptName}`).click()
    await expect(page.getByTestId(`prompt-preview-title-for-${promptName}`)).toContainText(promptName)
    await scan(page, testInfo.title)
  })

  teacherTest('scan prompt editor', async ({ page }, testInfo) => {
    const promptName = `axe-my-prompt-${testInfo.workerIndex}`

    await page.goto('/general')
    await acceptDisclaimer(page)
    await page.getByTestId('choose-prompt-button').click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.getByTestId('create-personal-prompt-button').click()
    await page.getByTestId('prompt-name-input').fill(promptName)
    await page.getByTestId('system-message-input').fill('axe test prompt')
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByTestId(`prompt-preview-title-for-${promptName}`)).toBeVisible()
    await page.getByTestId(`edit-prompt-${promptName}`).click()
    await expect(page.getByTestId('prompt-name-input')).toHaveValue(promptName)
    await scan(page, testInfo.title)
  })
})

adminTest.describe('axe wcag scan for my files', () => {
  adminTest.afterAll(writeAxeReport)

  adminTest('scan my files dialog with an expanded folder', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-my-files-'))
    try {
      mkdirSync(join(root, 'Course notes', 'week1'), { recursive: true })
      writeFileSync(join(root, 'Course notes', 'syllabus.md'), '# Syllabus')
      writeFileSync(join(root, 'Course notes', 'week1', 'lecture.md'), 'Lecture 1')

      await page.goto('/general')
      await acceptDisclaimer(page)
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await expect(dialog).toBeVisible()
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 2')
      await dialog.getByRole('button', { name: /^Course notes/ }).click()
      await expect(dialog.locator('[data-path="Course notes/syllabus.md"]')).toBeVisible()
      // Moving the mouse away so no tooltip is open during the scan.
      await page.mouse.move(0, 0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  adminTest('scan chat with a Markdown file open in the viewer', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-file-viewer-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(
        join(root, 'Course notes', 'lecture.md'),
        '# Eigenvalues\n\nSee [the notes](https://example.com) and [below](#example).\n\n## Example\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```python\nprint(1)\n```\n\n![chart](https://example.com/chart.png)',
      )

      await page.goto('/general')
      await acceptDisclaimer(page)
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
      await dialog.getByRole('button', { name: /^Course notes/ }).click()
      await dialog.getByRole('button', { name: 'Open lecture.md' }).click()
      await expect(dialog).toBeHidden()
      await expect(page.getByRole('region', { name: 'lecture.md' }).getByRole('heading', { name: 'Example' })).toBeVisible()
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  adminTest('scan chat with the file viewer minimized to the rail', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-viewer-rail-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(join(root, 'Course notes', 'lecture.md'), '# Eigenvalues\n\nAn eigenvector keeps its direction.')

      await page.goto('/general')
      await acceptDisclaimer(page)
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
      await dialog.getByRole('button', { name: /^Course notes/ }).click()
      await dialog.getByRole('button', { name: 'Open lecture.md' }).click()
      await expect(dialog).toBeHidden()
      const viewer = page.getByRole('region', { name: 'lecture.md' })
      await viewer.getByRole('button', { name: 'Minimize lecture.md' }).click()
      await expect(viewer).toBeHidden()
      await expect(page.getByTestId('right-rail').getByRole('button', { name: 'Open lecture.md' })).toBeVisible()
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  adminTest('scan chat with two files in the viewer menu', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-viewer-files-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(join(root, 'Course notes', 'lecture.md'), '# Eigenvalues\n\nAn eigenvector keeps its direction.')
      writeFileSync(join(root, 'Course notes', 'summary.md'), '# Summary\n\nShort.')

      await page.goto('/general')
      await acceptDisclaimer(page)
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await page.getByTestId('my-files-button').click()
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 2')
      for (const name of ['lecture.md', 'summary.md']) {
        if (name !== 'lecture.md') await page.getByTestId('my-files-button').click()
        await dialog.getByRole('button', { name: /^Course notes/ }).click()
        await dialog.getByRole('button', { name: `Open ${name}` }).click()
        await expect(dialog).toBeHidden()
      }
      const viewer = page.getByRole('region', { name: 'summary.md' })
      await expect(viewer.getByRole('heading', { level: 1, name: 'Summary' })).toBeVisible()
      await expect(viewer.getByRole('button', { name: 'summary.md', exact: true })).toHaveAttribute('aria-haspopup', 'menu')
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  adminTest('scan chat with a quick action on a quote', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-quick-action-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(join(root, 'Course notes', 'lecture.md'), '# Eigenvalues\n\nAn eigenvector keeps its direction.')

      await page.goto('/general')
      await acceptDisclaimer(page)
      await useMockModel(page)
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
      await dialog.getByRole('button', { name: /^Course notes/ }).click()
      await dialog.getByRole('button', { name: 'Open lecture.md' }).click()
      await expect(dialog).toBeHidden()

      const viewer = page.getByRole('region', { name: 'lecture.md' })
      const box = (await viewer.getByText('An eigenvector keeps its direction.').boundingBox())!
      await page.mouse.move(box.x + 1, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 })
      await page.mouse.up()
      await viewer.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Explain' }).click()
      await expect(page.getByTestId('quick-action-header')).toHaveText('Explain')
      await expect(page.getByTestId('assistant-message')).toBeVisible()
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  adminTest('scan a file open in the viewer on a narrow screen', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-narrow-viewer-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(join(root, 'Course notes', 'lecture.md'), '# Eigenvalues\n\nAn eigenvector keeps its direction.')

      await page.setViewportSize({ width: 800, height: 900 })
      await page.goto('/general')
      await acceptDisclaimer(page)
      await page.getByTestId('left-panel-open').click()
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
      await dialog.getByRole('button', { name: /^Course notes/ }).click()
      await dialog.getByRole('button', { name: 'Open lecture.md' }).click()
      await expect(dialog).toBeHidden()
      const viewer = page.getByRole('region', { name: 'lecture.md' })
      await expect(viewer.getByRole('heading', { name: 'Eigenvalues' })).toBeVisible()
      await expect(viewer.getByRole('button', { name: 'Back to chat' })).toBeVisible()
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  adminTest('scan chat with a PDF open in the viewer', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-pdf-viewer-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(
        join(root, 'Course notes', 'book.pdf'),
        makeTextPdf([['Chapter 1: Energy.'], ['Chapter 2: Entropy.']], { links: [{ page: 1, text: 'Go to chapter 2', to: 2 }] }),
      )

      await page.goto('/general')
      await acceptDisclaimer(page)
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
      await dialog.getByRole('button', { name: /^Course notes/ }).click()
      await dialog.getByRole('button', { name: 'Open book.pdf' }).click()
      await expect(dialog).toBeHidden()
      const viewer = page.getByRole('region', { name: 'book.pdf' })
      await expect(viewer.locator('.page[data-page-number="1"] .textLayer')).toContainText('Chapter 1: Energy.')
      await expect(viewer.locator('.page[data-page-number="1"] .annotationLayer a')).toHaveCount(1)
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

adminTest.describe('axe wcag scan for chat with attached folders', () => {
  adminTest.afterAll(writeAxeReport)

  adminTest('scan chat with an attached folder and file tool parts', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-attached-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(join(root, 'Course notes', 'syllabus.md'), 'The exam is on Friday.')

      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await useMockModel(page)
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
      await dialog.getByTestId('my-files-close').click()
      await expect(dialog).toBeHidden()

      await page.getByTestId('attach-button').click()
      await page.getByTestId('attach-from-my-files-option').click()
      await page.getByRole('checkbox', { name: 'Course notes' }).check()
      await page.getByTestId('attach-picker-done').click()
      await expect(page.getByTestId('attach-picker')).toBeHidden()

      // The mock model lists the attached folder and reads its first file
      await sendChatMessage(page, 'files Course notes')
      await closeSendPreference(page)
      await expect(page.getByTestId('assistant-message')).toContainText('The exam is on Friday.')
      // Scanned with their activity group open
      await page.getByRole('button', { name: '2 steps' }).click()
      await expect(page.getByTestId('tool-part')).toHaveCount(2)
      await expect(page.getByTestId('attached-folder')).toBeVisible()
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

adminTest.describe('axe wcag scan for chat with the PDF reader subagent', () => {
  adminTest.afterAll(writeAxeReport)

  adminTest('scan chat answer with a collapsed PDF reader card', async ({ page }, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'axe-pdf-reader-'))
    try {
      mkdirSync(join(root, 'Course notes'), { recursive: true })
      writeFileSync(join(root, 'Course notes', 'book.pdf'), makeTextPdf([['Chapter 1: Energy.'], ['The exam is on Friday.']]))

      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await useMockModel(page)
      await page.getByTestId('my-files-button').click()
      const dialog = page.getByRole('dialog', { name: 'My files' })
      await dialog.getByTestId('my-files-input-folder').setInputFiles(join(root, 'Course notes'))
      await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
      await dialog.getByTestId('my-files-close').click()
      await expect(dialog).toBeHidden()

      await page.getByTestId('attach-button').click()
      await page.getByTestId('attach-from-my-files-option').click()
      await page.getByRole('checkbox', { name: 'Course notes' }).check()
      await page.getByTestId('attach-picker-done').click()
      await expect(page.getByTestId('attach-picker')).toBeHidden()

      // The mock model delegates the PDF to read_pdf, whose subagent reads it in the browser
      await sendChatMessage(page, 'pdfread Course notes/book.pdf')
      await closeSendPreference(page)
      await expect(page.getByTestId('assistant-message')).toContainText('The exam is on Friday.')
      const card = page.getByTestId('subagent-card')
      await expect(card).toHaveAttribute('data-subagent-status', 'ok')
      // Collapsed, with no popover or tooltip open during the scan
      await expect(card.getByRole('button', { name: 'Subagent read_pdf finished' })).toHaveAttribute('aria-expanded', 'false')
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
      await scan(page, testInfo.title)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

adminTest.describe('axe wcag scan for agent outputs and notes', () => {
  adminTest.afterAll(writeAxeReport)

  adminTest('scan chat with an output file list', async ({ page }, testInfo) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await useMockModel(page)
    await sendChatMessage(page, 'writeout study-plan.md')
    await closeSendPreference(page)
    await expect(page.getByTestId('output-file')).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await scan(page, testInfo.title)
  })

  adminTest('scan my files dialog with the Outputs list and a note open', async ({ page }, testInfo) => {
    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await useMockModel(page)
    await sendChatMessage(page, 'writeout study-plan.md')
    await closeSendPreference(page)
    await expect(page.getByTestId('output-file')).toBeVisible()
    await sendChatMessage(page, 'note Goal: pass the exam.')
    await expect(page.getByTestId('tool-part').nth(1)).toHaveAttribute('data-tool-status', 'ok')

    await page.getByTestId('my-files-button').click()
    const dialog = page.getByRole('dialog', { name: 'My files' })
    await dialog.getByRole('button', { name: /^Outputs/ }).click()
    await expect(dialog.getByRole('button', { name: 'Download study-plan.md' })).toBeVisible()
    await dialog.getByRole('button', { name: /^Agent notes/ }).click()
    await dialog.getByRole('button', { name: 'View learner-profile.md' }).click()
    await expect(dialog.getByTestId('my-files-note-text')).toContainText('Goal: pass the exam.')
    await page.mouse.move(0, 0)
    await scan(page, testInfo.title)
  })
})

adminTest.describe('axe wcag scan for Azure pricing', () => {
  adminTest.afterAll(writeAxeReport)

  const meter = (price: number) => ({ price, source: 'GPT-5.1 Data Zone' })
  const prices = {
    fetchedAt: '2026-11-27T06:00:00.000Z',
    eurPerUsd: 0.8977,
    models: [
      {
        modelName: 'gpt-5.1',
        displayName: 'GPT-5.1',
        enabled: true,
        meteredFields: ['input', 'cachedInput', 'output'],
        azurePrice: { input: meter(1.5), output: meter(11) },
        baseline: { input: meter(1.375), output: meter(11) },
        missingMeters: ['GPT-5.1 Data Zones'],
      },
    ],
  }
  const alerts = [
    {
      id: 'axe-alert',
      displayName: 'GPT-5.1',
      priceField: 'input',
      baselinePrice: 1.375,
      azurePrice: 1.5,
      eurPerUsd: 0.8977,
    },
  ]

  adminTest.beforeEach(async ({ page }) => {
    await page.route(/\/api\/admin\/azure-prices$/, (route) => route.fulfill({ json: prices }))
    await page.route(/\/api\/admin\/azure-price-alerts$/, (route) => route.fulfill({ json: alerts }))
  })

  adminTest('scan the Azure pricing page with all prices shown', async ({ page }, testInfo) => {
    await page.goto('/admin/azure-pricing')
    await acceptDisclaimer(page)
    await expect(page.getByRole('table', { name: 'Changed prices' })).toBeVisible()
    await page.getByLabel('Show all prices').check()
    await expect(page.getByRole('table', { name: 'Azure model prices' })).toBeVisible()
    await page.mouse.move(0, 0)
    await scan(page, testInfo.title)
  })

  adminTest('scan a price alert in the notification banner', async ({ page }, testInfo) => {
    await page.goto('/general')
    await acceptDisclaimer(page)
    await expect(page.getByRole('button', { name: /GPT-5\.1/ })).toBeVisible()
    await page.mouse.move(0, 0)
    await scan(page, testInfo.title)
  })
})
