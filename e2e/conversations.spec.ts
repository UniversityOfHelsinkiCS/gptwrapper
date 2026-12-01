import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import {
  acceptDisclaimer,
  closeSendPreference,
  closeSnackbars,
  seedConversations,
  seededConversationId,
  sendChatMessage,
  useMockModel,
} from './utils/test-helpers'
import { adminTest, studentTest, teacherTest } from './fixtures'

const conversationUrl = /\?conversation=[0-9a-f-]{36}$/

for (const [role, roleTest] of [
  ['student', studentTest],
  ['admin', adminTest],
] as const) {
  roleTest.describe(`Conversations for ${role}`, () => {
    roleTest.beforeEach(async ({ page }) => {
      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await useMockModel(page)
    })

    roleTest('a conversation stays over a reload', async ({ page }) => {
      await sendChatMessage(page, 'say first conversation')
      await closeSendPreference(page)
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')
      await expect(page).toHaveURL(conversationUrl)
      const firstUrl = page.url()

      await page.reload()
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')
      await expect(page).toHaveURL(firstUrl)
    })

    roleTest('New starts an empty conversation, also over a reload, and Back returns to the previous one', async ({ page }) => {
      await sendChatMessage(page, 'say first conversation')
      await closeSendPreference(page)
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')
      await expect(page).toHaveURL(conversationUrl)
      const firstUrl = page.url()

      // New conversations are in the general chat, also from a course's chat
      await page.getByTestId('new-conversation-button').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page).toHaveURL('/general?new')
      await expect(page.getByTestId('user-message')).toHaveCount(0)

      // ?new stays empty over a reload
      await page.reload()
      await expect(page.getByTestId('chat-input').first()).toBeVisible()
      await expect(page.getByTestId('user-message')).toHaveCount(0)

      await sendChatMessage(page, 'say second conversation')
      await expect(page.getByTestId('assistant-message')).toContainText('second conversation')
      await expect(page).toHaveURL(conversationUrl)
      expect(page.url()).not.toBe(firstUrl)

      await page.goBack()
      await expect(page).toHaveURL(firstUrl)
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')
    })

    roleTest('the bare URL reopens the conversation last open in the course', async ({ page }) => {
      const [first, second] = [seededConversationId(1), seededConversationId(2)]
      await seedConversations(page, [
        { id: first, courseId: 'test-course-course-id', title: 'First', minutesAgo: 2 },
        { id: second, courseId: 'test-course-course-id', title: 'Second', minutesAgo: 1 },
      ])

      await page.goto(`/test-course-course-id?conversation=${first}`)
      await expect(page.getByTestId('assistant-message')).toContainText('answer of First')
      await page.goto('/test-course-course-id')
      await expect(page).toHaveURL(`/test-course-course-id?conversation=${first}`)
      await expect(page.getByTestId('assistant-message')).toContainText('answer of First')

      await page.goto(`/test-course-course-id?conversation=${second}`)
      await expect(page.getByTestId('assistant-message')).toContainText('answer of Second')
      await page.goto('/test-course-course-id')
      await expect(page).toHaveURL(`/test-course-course-id?conversation=${second}`)
    })

    roleTest('New conversation while streaming keeps the answer so far in the conversation it belongs to', async ({ page }) => {
      await sendChatMessage(page, 'say hello')
      await closeSendPreference(page)
      await expect(page.getByTestId('assistant-message')).toContainText('hello')

      // The mock model thinks for a second before it answers `think <answer>`
      await sendChatMessage(page, 'think The answer that never came.')
      await expect(page.getByTestId('thinking-block')).toHaveAttribute('data-thinking', 'true')
      await page.getByTestId('new-conversation-button').click()

      await expect(page).toHaveURL(/\?new$/)
      await expect(page.getByTestId('user-message')).toHaveCount(0)
      await expect(page.getByTestId('thinking-block')).toHaveCount(0)
      await expect(page.getByTestId('chat-input').first()).toBeEnabled()

      await page.goBack()
      await expect(page.getByTestId('user-message')).toHaveCount(2)
      const answer = page.getByTestId('assistant-message').nth(1)
      await expect(answer.getByTestId('thinking-block')).toHaveAttribute('data-thinking', 'false')
      await expect(answer).not.toContainText('The answer that never came.')

      // The answer did not arrive later either, in any conversation
      await page.waitForTimeout(1500)
      await expect(page.getByTestId('assistant-message').nth(1)).not.toContainText('The answer that never came.')
      await page.goForward()
      await expect(page.getByTestId('assistant-message')).toHaveCount(0)
    })

    roleTest('a conversation that is not on this device opens a new one', async ({ page }) => {
      await page.goto('/test-course-course-id?conversation=00000000-0000-4000-8000-000000000000')
      await expect(page.getByText('Conversation not found on this device')).toBeVisible()
      await expect(page.getByTestId('user-message')).toHaveCount(0)
      await expect(page).toHaveURL(/\/test-course-course-id\?new$/)

      await sendChatMessage(page, 'say found')
      await closeSendPreference(page)
      await expect(page.getByTestId('assistant-message')).toContainText('found')
      await expect(page).toHaveURL(conversationUrl)
      await expect(page).not.toHaveURL(/00000000-0000/)
    })
  })
}

adminTest('each conversation restores its own model and prompt', async ({ page }) => {
  const promptName = `mocktest conversation prompt ${adminTest.info().workerIndex}`
  await page.goto('/general')
  await acceptDisclaimer(page)
  await useMockModel(page)

  // Conversation A: the mock model and a prompt
  await page.getByTestId('choose-prompt-button').click()
  await page.getByTestId('create-personal-prompt-button').click()
  await page.getByTestId('prompt-name-input').fill(promptName)
  await page.getByTestId('system-message-input').fill(promptName)
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByTestId('close-modal').click()
  await expect(page.getByTestId('prompt-name')).toContainText(promptName)
  await sendChatMessage(page, 'say first')
  await closeSendPreference(page)
  await expect(page.getByTestId('assistant-message')).toContainText(promptName)
  await expect(page).toHaveURL(conversationUrl)
  const firstUrl = page.url()

  // Conversation B starts with the same model and prompt, then gets no prompt and another model
  await page.getByTestId('new-conversation-button').click()
  await expect(page).toHaveURL(/\?new$/)
  await expect(page.getByTestId('prompt-name')).toContainText(promptName)
  await page.getByRole('button', { name: 'Stop using the prompt' }).click()
  await expect(page.getByTestId('prompt-name')).toHaveCount(0)
  await sendChatMessage(page, 'say second')
  await expect(page.getByTestId('assistant-message')).toContainText('second')
  await expect(page).toHaveURL(conversationUrl)
  const secondUrl = page.url()
  await page.getByTestId('model-selector').first().click()
  await page.getByTestId('gpt-6-luna-option').first().click()
  await expect(page.getByTestId('model-selector').first()).toContainText('GPT-6 Luna')

  await page.goto(firstUrl)
  await expect(page.getByTestId('assistant-message')).toContainText(promptName)
  await expect(page.getByTestId('model-selector').first()).toContainText('Mock')
  await expect(page.getByTestId('prompt-name')).toContainText(promptName)

  await page.goto(secondUrl)
  await expect(page.getByTestId('assistant-message')).toContainText('second')
  await expect(page.getByTestId('model-selector').first()).toContainText('GPT-6 Luna')
  await expect(page.getByTestId('prompt-name')).toHaveCount(0)

  // A new conversation starts from the model and the prompt picked last
  await page.getByTestId('new-conversation-button').click()
  await expect(page).toHaveURL(/\?new$/)
  await expect(page.getByTestId('model-selector').first()).toContainText('GPT-6 Luna')
  await expect(page.getByTestId('prompt-name')).toHaveCount(0)
})

/** Creates an own prompt in the prompt dialog (open), which then previews it. */
const createOwnPrompt = async (page: Page, name: string) => {
  await page.getByTestId('create-personal-prompt-button').click()
  await page.getByTestId('prompt-name-input').fill(name)
  await page.getByTestId('system-message-input').fill(name)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId(`prompt-preview-title-for-${name}`)).toBeVisible()
}

adminTest('picking a prompt in a conversation with messages opens a new conversation, the old one keeps its prompt', async ({ page }) => {
  const worker = adminTest.info().workerIndex
  const [first, second] = [`mocktest pick first ${worker}`, `mocktest pick second ${worker}`]
  await page.goto('/general?new')
  await acceptDisclaimer(page)
  await useMockModel(page)

  // In the new, empty conversation the picks apply to it
  await page.getByTestId('choose-prompt-button').click()
  await createOwnPrompt(page, second)
  await createOwnPrompt(page, first)
  await closeSnackbars(page)
  await page.getByTestId('close-modal').click()
  await expect(page).toHaveURL('/general')
  await expect(page.getByTestId('prompt-name')).toContainText(first)
  await sendChatMessage(page, 'say hello first')
  await closeSendPreference(page)
  await expect(page.getByTestId('assistant-message')).toContainText(first)
  await expect(page).toHaveURL(conversationUrl)
  const firstUrl = page.url()

  // Picking another prompt opens a new conversation with it
  await page.getByTestId('choose-prompt-button').click()
  // (My prompts is open, the dialog previews the prompt in use)
  await page.getByTestId(`prompt-row-${second}`).click()
  await page.getByTestId('change-to-prompt-button').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL('/general?new')
  await expect(page.getByTestId('user-message')).toHaveCount(0)
  await expect(page.getByTestId('prompt-name')).toContainText(second)
  await expect(page.getByTestId('chat-input').first()).toBeFocused()

  // The old conversation keeps its prompt
  await page.getByTestId('conversation-list').getByText('say hello first').click()
  await expect(page).toHaveURL(firstUrl)
  await expect(page.getByTestId('assistant-message')).toContainText(first)
  await expect(page.getByTestId('prompt-name')).toContainText(first)

  // Clearing it opens a new conversation without a prompt; the old one still has its prompt
  await page.getByRole('button', { name: 'Stop using the prompt' }).click()
  await expect(page).toHaveURL('/general?new')
  await expect(page.getByTestId('user-message')).toHaveCount(0)
  await expect(page.getByTestId('prompt-name')).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(firstUrl)
  await expect(page.getByTestId('prompt-name')).toContainText(first)

  // Later new conversations start without a prompt, the last pick
  await page.getByTestId('new-conversation-button').click()
  await expect(page).toHaveURL('/general?new')
  await expect(page.getByTestId('prompt-name')).toHaveCount(0)
})

adminTest('on a phone, picking a prompt closes the sidebar drawer like New conversation does', async ({ page }) => {
  const name = `mocktest drawer pick ${adminTest.info().workerIndex}`
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/general?new')
  await acceptDisclaimer(page)

  await page.getByTestId('left-panel-open').click()
  const list = page.getByTestId('conversation-list')
  await expect(list).toBeVisible()
  await page.getByTestId('choose-prompt-button').click()
  await createOwnPrompt(page, name)
  await closeSnackbars(page)
  await page.getByTestId('close-modal').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(list).toBeHidden()
  await expect(page.getByTestId('chat-input').first()).toBeVisible()
})

teacherTest("picking a course's prompt from the general chat opens a new conversation in the course", async ({ page }) => {
  const promptName = `mocktest cross course ${teacherTest.info().workerIndex}`
  // The course has a conversation it would reopen on its bare URL
  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)
  await useMockModel(page)
  await sendChatMessage(page, 'say in the course')
  await closeSendPreference(page)
  await expect(page).toHaveURL(conversationUrl)

  // New conversations are in the general chat
  await page.getByTestId('new-conversation-button').click()
  await expect(page).toHaveURL('/general?new')
  await sendChatMessage(page, 'say in general')
  await expect(page.getByTestId('assistant-message')).toContainText('in general')
  await expect(page).toHaveURL(conversationUrl)

  // A prompt made for the course in the general chat's dialog is not picked there
  await page.getByTestId('choose-prompt-button').click()
  await page.getByTestId('create-course-prompt-test-course-course-id-button').click()
  await page.getByTestId('prompt-name-input').fill(promptName)
  await page.getByTestId('system-message-input').fill(promptName)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId(`prompt-preview-title-for-${promptName}`)).toBeVisible()
  await page.getByTestId('change-to-prompt-button').click()

  await expect(page).toHaveURL('/test-course-course-id?new')
  await expect(page.getByTestId('user-message')).toHaveCount(0)
  await expect(page.getByTestId('prompt-name')).toContainText(promptName)
  await sendChatMessage(page, 'say with the course prompt')
  await expect(page.getByTestId('assistant-message')).toContainText(promptName)

  // The general chat's conversation has no prompt
  await page.getByTestId('conversation-list').getByText('say in general').click()
  await expect(page).toHaveURL(/\/general\?conversation=/)
  await expect(page.getByTestId('prompt-name')).toHaveCount(0)
})

adminTest('embedded mode keeps one conversation and asks before clearing it', async ({ page }) => {
  await page.goto('/test-course-course-id?embedded=true')
  await acceptDisclaimer(page)
  await useMockModel(page)
  await sendChatMessage(page, 'say embedded hello')
  await closeSendPreference(page)
  await expect(page.getByTestId('assistant-message')).toContainText('embedded hello')
  await expect(page).not.toHaveURL(/conversation=/)
  // No history: no list, nothing in the conversation store
  await expect(page.getByTestId('conversation-list')).toHaveCount(0)
  await expect(page.getByTestId('conversations-open-button')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('chat-conversations'))).toBeNull()

  await page.reload()
  await expect(page.getByTestId('assistant-message')).toContainText('embedded hello')

  await page.getByTestId('new-conversation-button').first().click()
  await page.getByTestId('submit-confirm-reset').click()
  await expect(page.getByTestId('assistant-message')).toHaveCount(0)
  await expect(page).not.toHaveURL(/conversation=|new/)
})

studentTest('the conversations saved before the history are moved into it once, and open from the list across courses', async ({ page }) => {
  // Saved by the app before the conversation history: one conversation per course (the general chat's under
  // `course-general`), old message format. Written before the app starts, on the first load only.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded-old-conversations')) return
    sessionStorage.setItem('seeded-old-conversations', '1')
    const state = (value: unknown) => JSON.stringify({ value })
    localStorage.setItem('model-v2', state('mock'))
    localStorage.setItem(
      'course-test-course-course-id-chat-messages',
      state([
        { role: 'user', content: 'old course question' },
        {
          role: 'assistant',
          content: 'old **course** answer',
          toolCalls: {},
          generationInfo: { model: 'mock', temperature: 0.5, promptInfo: { type: 'custom', systemMessage: '' } },
        },
      ]),
    )
    localStorage.setItem('course-test-course-course-id-chat-model-temperature', state(0.5))
    localStorage.setItem(
      'course-general-chat-messages',
      state([
        { role: 'user', content: 'old general question' },
        { role: 'assistant', content: 'old general answer' },
      ]),
    )
  })

  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)

  // The course's old conversation is the one open in the course
  await expect(page).toHaveURL(conversationUrl)
  await expect(page.getByTestId('user-message')).toContainText('old course question')
  await expect(page.getByTestId('assistant-message')).toContainText('old course answer')
  const rows = page.getByTestId('conversation-list').getByTestId('conversation-row')
  await expect(rows).toHaveCount(2)
  const generalRow = rows.filter({ hasText: 'old general question' })
  await expect(generalRow.getByTestId('conversation-course-chip')).toHaveText('General chat')
  expect(
    await page.evaluate(() => [
      localStorage.getItem('course-test-course-course-id-chat-messages'),
      localStorage.getItem('course-general-chat-messages'),
      localStorage.getItem('course-test-course-course-id-chat-model-temperature'),
      localStorage.getItem('chat-conversations-migrated'),
    ]),
  ).toEqual([null, null, null, '1'])

  // Only once: nothing is added over a reload
  await page.reload()
  await expect(page.getByTestId('assistant-message')).toContainText('old course answer')
  await expect(rows).toHaveCount(2)

  // A conversation of another course opens in its own course, where it can be continued
  await generalRow.getByTestId('conversation-link').click()
  await expect(page).toHaveURL(/\/general\?conversation=[0-9a-f-]{36}$/)
  await expect(page.getByTestId('assistant-message')).toContainText('old general answer')
  await expect(generalRow.getByTestId('conversation-link')).toHaveAttribute('aria-current', 'page')
  await expect(rows.filter({ hasText: 'old course question' }).getByTestId('conversation-course-chip')).toHaveCount(1)
  await useMockModel(page)
  await sendChatMessage(page, 'say continued in general')
  await closeSendPreference(page)
  await expect(page.getByTestId('assistant-message').nth(1)).toContainText('continued in general')
  await expect(rows).toHaveCount(2)
})

studentTest('the sidebar lists the conversations: switch, rename and delete', async ({ page }) => {
  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)
  await useMockModel(page)

  const list = page.getByTestId('conversation-list')
  const rows = list.getByTestId('conversation-row')
  const row = (title: string) => rows.filter({ hasText: title })
  await expect(list.getByTestId('conversation-list-empty')).toBeVisible()

  await sendChatMessage(page, 'say alpha')
  await closeSendPreference(page)
  await expect(page.getByTestId('assistant-message')).toContainText('alpha')
  await expect(page).toHaveURL(conversationUrl)
  const firstUrl = page.url()

  await page.getByTestId('new-conversation-button').click()
  await sendChatMessage(page, 'say beta')
  await expect(page.getByTestId('assistant-message')).toContainText('beta')
  await expect(page).toHaveURL(conversationUrl)

  await expect(rows).toHaveCount(2)
  await expect(row('say beta').getByTestId('conversation-link')).toHaveAttribute('aria-current', 'page')

  // Clicking a row opens that conversation
  await row('say alpha').getByTestId('conversation-link').click()
  await expect(page).toHaveURL(firstUrl)
  await expect(page.getByTestId('assistant-message')).toContainText('alpha')
  await expect(row('say alpha').getByTestId('conversation-link')).toHaveAttribute('aria-current', 'page')

  // The collapsed sidebar's Conversations button opens the sidebar with focus on the open conversation
  await page.getByTestId('left-panel-close').click()
  await expect(list).toHaveCount(0)
  await page.getByTestId('conversations-open-button').click()
  await expect(row('say alpha').getByTestId('conversation-link')).toBeFocused()

  // Rename, kept over a reload
  await row('say alpha').getByTestId('conversation-menu-button').click()
  await page.getByTestId('conversation-rename').click()
  await page.getByTestId('conversation-rename-input').fill('Renamed alpha')
  await page.getByTestId('conversation-rename-save').click()
  await expect(row('Renamed alpha')).toHaveCount(1)
  await page.reload()
  await expect(row('Renamed alpha')).toHaveCount(1)
  await expect(row('say alpha')).toHaveCount(0)

  // Delete another conversation: the open one stays
  await row('say beta').getByTestId('conversation-menu-button').click()
  await page.getByTestId('conversation-delete').click()
  await expect(page.getByRole('dialog')).toContainText('say beta')
  await page.getByTestId('conversation-delete-confirm').click()
  await expect(rows).toHaveCount(1)
  await expect(page).toHaveURL(firstUrl)
  await expect(page.getByTestId('assistant-message')).toContainText('alpha')

  // Delete the open (course) conversation: a new conversation opens in the general chat in its place
  await row('Renamed alpha').getByTestId('conversation-menu-button').click()
  await page.getByTestId('conversation-delete').click()
  await page.getByTestId('conversation-delete-confirm').click()
  await expect(rows).toHaveCount(0)
  await expect(page).toHaveURL('/general?new')
  await expect(page.getByTestId('user-message')).toHaveCount(0)
  await page.reload()
  await expect(list.getByTestId('conversation-list-empty')).toBeVisible()
})

studentTest('older conversations move to OPFS and open from there, and delete works in both tiers', async ({ page }) => {
  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)

  // Seven saved conversations, as if from earlier sessions; the next start moves all but the five newest to OPFS.
  const ids = Array.from({ length: 7 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`)
  await page.evaluate((ids) => {
    const now = Date.now()
    const entries = ids.map((id, i) => ({
      id,
      courseId: 'test-course-course-id',
      title: `Seeded ${i}`,
      titleSource: 'user',
      createdAt: now - (ids.length - i) * 60_000,
      updatedAt: now - (ids.length - i) * 60_000,
      model: 'mock',
      attachedFolders: [],
      tier: 'hot',
    }))
    localStorage.setItem('chat-conversations', JSON.stringify({ version: 1, entries, tombstones: [] }))
    ids.forEach((id, i) => {
      const messages = [
        { role: 'user', content: `seeded question ${i}` },
        { role: 'assistant', parts: [{ type: 'text', text: `seeded answer ${i}` }] },
      ]
      localStorage.setItem(`chat-conversation-${id}`, JSON.stringify({ value: messages, messagesVersion: 2 }))
    })
  }, ids)
  await page.reload()

  const tiers = () =>
    page.evaluate(async (ids) => {
      const index = JSON.parse(localStorage.getItem('chat-conversations') ?? '{"entries":[]}') as { entries: { id: string; tier: string }[] }
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('conversations', { create: true })
      const hasFile = async (id: string) =>
        dir.getFileHandle(`${id}.json`).then(
          () => true,
          () => false,
        )
      return Promise.all(
        ids.map(async (id) => ({
          tier: index.entries.find((entry) => entry.id === id)?.tier,
          body: localStorage.getItem(`chat-conversation-${id}`) !== null,
          file: await hasFile(id),
        })),
      )
    }, ids)
  const cold = { tier: 'cold', body: false, file: true }
  const hot = { tier: 'hot', body: true, file: false }

  await expect.poll(tiers).toEqual([cold, cold, hot, hot, hot, hot, hot])

  // The oldest opens from OPFS with its messages and is hot after that; the least recently updated other one moves out.
  const rows = page.getByTestId('conversation-list').getByTestId('conversation-row')
  await rows.filter({ hasText: 'Seeded 0' }).getByTestId('conversation-link').click()
  await expect(page.getByTestId('user-message')).toContainText('seeded question 0')
  await expect(page.getByTestId('assistant-message')).toContainText('seeded answer 0')
  await expect.poll(tiers).toEqual([hot, cold, cold, hot, hot, hot, hot])

  // Reopened over a reload, from localStorage now
  await page.reload()
  await expect(page.getByTestId('assistant-message')).toContainText('seeded answer 0')

  // Delete a cold one and a hot one
  for (const title of ['Seeded 1', 'Seeded 6']) {
    await rows.filter({ hasText: title }).getByTestId('conversation-menu-button').click()
    await page.getByTestId('conversation-delete').click()
    await page.getByTestId('conversation-delete-confirm').click()
    await expect(rows.filter({ hasText: title })).toHaveCount(0)
  }
  const gone = { tier: undefined, body: false, file: false }
  await expect.poll(tiers).toEqual([hot, gone, cold, hot, hot, hot, gone])
})

studentTest('the settings delete conversations older than an age and all conversations', async ({ page }) => {
  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)

  const DAY = 24 * 60 * 60 * 1000
  const seeded = [
    { id: '00000000-0000-4000-8000-000000000010', title: 'Seeded today', age: 0 },
    { id: '00000000-0000-4000-8000-000000000011', title: 'Seeded 40 days', age: 40 },
    { id: '00000000-0000-4000-8000-000000000012', title: 'Seeded 100 days', age: 100 },
    { id: '00000000-0000-4000-8000-000000000013', title: 'Seeded 400 days', age: 400 },
  ]
  await page.evaluate(
    ({ seeded, DAY }) => {
      const now = Date.now()
      const entries = seeded.map(({ id, title, age }) => ({
        id,
        courseId: 'test-course-course-id',
        title,
        titleSource: 'user',
        createdAt: now - age * DAY,
        updatedAt: now - age * DAY,
        model: 'mock',
        attachedFolders: [],
        tier: 'hot',
      }))
      localStorage.setItem('chat-conversations', JSON.stringify({ version: 1, entries, tombstones: [] }))
      for (const { id, title } of seeded) {
        const messages = [{ role: 'user', content: `question of ${title}` }]
        localStorage.setItem(`chat-conversation-${id}`, JSON.stringify({ value: messages, messagesVersion: 2 }))
      }
    },
    { seeded, DAY },
  )

  // The 100 days old one is open: deleting it leaves the chat on a new conversation
  await page.goto(`/test-course-course-id?conversation=${seeded[2].id}`)
  await expect(page.getByTestId('user-message')).toContainText('question of Seeded 100 days')
  const rows = page.getByTestId('conversation-list').getByTestId('conversation-row')
  await expect(rows).toHaveCount(4)

  const openSettings = async () => {
    await page.getByTestId('global-menu-button').click()
    await page.getByTestId('open-global-settings-button').click()
    const section = page.getByRole('region', { name: 'Conversations' })
    await expect(section).toBeVisible()
    return section
  }

  let section = await openSettings()
  await expect(section.getByTestId('conversations-settings-count')).toHaveText('Saved conversations: 4')
  await expect(section).toContainText('stored only in this browser')

  await section.getByRole('combobox', { name: 'Delete conversations older than' }).click()
  await page.getByRole('option', { name: '90 days' }).click()
  await section.getByTestId('conversations-settings-delete-older').click()
  const confirm = page.getByRole('dialog', { name: 'Delete old conversations?' })
  await expect(confirm).toContainText('more than 90 days ago')
  await expect(confirm).toContainText('2 in total')
  await confirm.getByTestId('conversations-settings-confirm').click()
  await expect(confirm).toHaveCount(0)
  await expect(section.getByTestId('conversations-settings-count')).toHaveText('Saved conversations: 2')
  await expect(page.getByText('Conversations deleted: 2')).toBeVisible()
  await page.keyboard.press('Escape')
  await closeSnackbars(page)

  await expect(page).toHaveURL(/\?new$/)
  await expect(page.getByTestId('user-message')).toHaveCount(0)
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Seeded today' })).toHaveCount(1)
  await expect(rows.filter({ hasText: 'Seeded 40 days' })).toHaveCount(1)

  section = await openSettings()
  await section.getByTestId('conversations-settings-delete-all').click()
  const confirmAll = page.getByRole('dialog', { name: 'Delete all conversations?' })
  await expect(confirmAll).toContainText('2 in total')
  await confirmAll.getByTestId('conversations-settings-confirm').click()
  await expect(section.getByTestId('conversations-settings-count')).toHaveText('Saved conversations: 0')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('conversation-list-empty')).toBeVisible()

  await page.reload()
  await expect(page.getByTestId('conversation-list-empty')).toBeVisible()
  expect(
    await page.evaluate(
      (ids) => ids.filter((id) => localStorage.getItem(`chat-conversation-${id}`) !== null),
      seeded.map((s) => s.id),
    ),
  ).toEqual([])
})

studentTest('a full storage shows a warning whose action opens the conversations settings', async ({ page }) => {
  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)
  await useMockModel(page)

  // Conversation bodies no longer fit (nothing else can be moved to OPFS: the open one is the only one)
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    ;(window as { restoreSetItem?: () => void }).restoreSetItem = () => {
      Storage.prototype.setItem = setItem
    }
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith('chat-conversation-')) throw new DOMException('full', 'QuotaExceededError')
      return setItem.call(this, key, value)
    }
  })
  await sendChatMessage(page, 'say not saved')
  await closeSendPreference(page)
  await expect(page.getByTestId('assistant-message')).toContainText('not saved')
  const warning = page.getByTestId('conversation-storage-full')
  await expect(warning).toContainText('Storage is full, this conversation is not being saved.')

  await warning.getByRole('button', { name: 'Manage conversations' }).click()
  const heading = page.getByRole('dialog').getByRole('heading', { name: 'Conversations' })
  await expect(heading).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Saving works again: the warning goes away with the next save
  await page.evaluate(() => (window as { restoreSetItem?: () => void }).restoreSetItem?.())
  await sendChatMessage(page, 'say saved again')
  await expect(page.getByTestId('assistant-message').last()).toContainText('saved again')
  await expect(warning).toHaveCount(0)
  await expect(page).toHaveURL(conversationUrl)
})

studentTest('the settings download all conversations from both tiers as a zip', async ({ page }) => {
  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)

  // Seven conversations: the next start moves the two oldest to OPFS. Two have the same title on the same day.
  const DAY = 24 * 60 * 60 * 1000
  const seeded = [
    { courseId: 'general', title: 'Seeded general', age: 10 },
    { courseId: 'test-course-course-id', title: 'Same title', age: 9 },
    { courseId: 'test-course-course-id', title: 'Same title', age: 9 },
    { courseId: 'test-course-course-id', title: 'What is a/b?', age: 3 },
    { courseId: 'test-course-course-id', title: 'Seeded 4', age: 2 },
    { courseId: 'test-course-course-id', title: 'Seeded 5', age: 1 },
    { courseId: 'test-course-course-id', title: 'Seeded 6', age: 0 },
  ].map((conversation, i) => ({ ...conversation, id: `00000000-0000-4000-8000-00000000002${i}` }))
  await page.evaluate(
    ({ seeded, DAY }) => {
      const now = Date.now()
      const entries = seeded.map(({ id, courseId, title, age }, i) => ({
        id,
        courseId,
        courseName: courseId === 'general' ? undefined : 'Stored course name',
        title,
        titleSource: 'user',
        createdAt: now - age * DAY + i,
        updatedAt: now - age * DAY + i,
        model: 'mock',
        attachedFolders: [],
        tier: 'hot',
      }))
      localStorage.setItem('chat-conversations', JSON.stringify({ version: 1, entries, tombstones: [] }))
      for (const { id, title } of seeded) {
        const messages = [
          { role: 'user', content: `question of ${title}` },
          { role: 'assistant', parts: [{ type: 'text', text: `answer of ${title}` }] },
        ]
        localStorage.setItem(`chat-conversation-${id}`, JSON.stringify({ value: messages, messagesVersion: 2 }))
      }
    },
    { seeded, DAY },
  )
  await page.reload()
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (JSON.parse(localStorage.getItem('chat-conversations') ?? '{"entries":[]}') as { entries: { tier: string }[] }).entries.filter(
            (e) => e.tier === 'cold',
          ).length,
      ),
    )
    .toBe(2)

  await page.getByTestId('global-menu-button').click()
  await page.getByTestId('open-global-settings-button').click()
  const section = page.getByRole('region', { name: 'Conversations' })
  const [download] = await Promise.all([page.waitForEvent('download'), section.getByRole('button', { name: 'Download all conversations (.zip)' }).click()])
  expect(download.suggestedFilename()).toMatch(/^currechat-conversations-\d{4}-\d{2}-\d{2}\.zip$/)

  const files = unzipSync(new Uint8Array(readFileSync(await download.path())))
  const names = Object.keys(files).sort()
  const date = (age: number) => {
    const d = new Date(Date.now() - age * DAY)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  expect(names).toHaveLength(8)
  expect(names).toContain('conversations.json')
  expect(names).toContain(`general/${date(10)} Seeded general.md`)
  const courseFolder = names.find((name) => name.endsWith(`${date(9)} Same title.md`))?.split('/')[0]
  expect(courseFolder).toMatch(/^.+ \(test-course-course-id\)$/)
  for (const name of [`${date(9)} Same title (2).md`, `${date(3)} What is a_b_.md`, `${date(0)} Seeded 6.md`])
    expect(names).toContain(`${courseFolder}/${name}`)

  expect(strFromU8(files[`general/${date(10)} Seeded general.md`])).toContain('answer of Seeded general')
  const backup = JSON.parse(strFromU8(files['conversations.json'])) as { conversations: { entry: { id: string }; messages: { messagesVersion: number } }[] }
  expect(backup.conversations.map((c) => c.entry.id).sort()).toEqual(seeded.map((s) => s.id))
  expect(backup.conversations.every((c) => c.messages.messagesVersion === 2)).toBe(true)
})

studentTest('a conversation of a course that can no longer be used opens read-only', async ({ page }) => {
  await page.goto('/general')
  await acceptDisclaimer(page)

  // `sandbox`: the student is not enrolled (403); `example-course-id`: enrolled, but the course has ended
  const seeded = [
    { id: '00000000-0000-4000-8000-000000000020', courseId: 'sandbox', title: 'Left course' },
    { id: '00000000-0000-4000-8000-000000000021', courseId: 'example-course-id', title: 'Ended course' },
  ]
  await page.evaluate((seeded) => {
    const now = Date.now()
    const entries = seeded.map(({ id, courseId, title }) => ({
      id,
      courseId,
      courseName: `Stored ${title}`,
      title,
      titleSource: 'user',
      createdAt: now,
      updatedAt: now,
      model: 'gpt-5.1',
      attachedFolders: [],
      tier: 'hot',
    }))
    localStorage.setItem('chat-conversations', JSON.stringify({ version: 1, entries, tombstones: [] }))
    for (const { id, title } of seeded) {
      const messages = [
        { role: 'user', content: `question of ${title}` },
        { role: 'assistant', parts: [{ type: 'text', text: `answer of ${title}` }] },
      ]
      localStorage.setItem(`chat-conversation-${id}`, JSON.stringify({ value: messages, messagesVersion: 2 }))
    }
  }, seeded)

  const view = page.getByTestId('read-only-conversation')
  const rows = page.getByTestId('conversation-list').getByTestId('conversation-row')

  // No access
  await page.goto(`/sandbox?conversation=${seeded[0].id}`)
  await expect(view).toBeVisible()
  await expect(page).toHaveURL(`/sandbox?conversation=${seeded[0].id}`)
  await expect(view.getByRole('heading', { level: 1 })).toHaveText('Left course')
  await expect(page.getByTestId('read-only-reason')).toContainText('You no longer have access to this course chat.')
  await expect(page.getByTestId('read-only-model')).toHaveText('Model: GPT-5.1')
  await expect(page.getByTestId('user-message')).toContainText('question of Left course')
  await expect(page.getByTestId('assistant-message')).toContainText('answer of Left course')
  await expect(page.getByTestId('chat-input')).toHaveCount(0)
  await expect(view.getByTestId('email-button')).toBeEnabled()
  await expect(view.getByTestId('download-button')).toBeEnabled()
  await expect(rows).toHaveCount(2)

  // Ended course, opened from the list
  await rows.filter({ hasText: 'Ended course' }).getByTestId('conversation-link').click()
  await expect(page).toHaveURL(`/example-course-id?conversation=${seeded[1].id}`)
  await expect(page.getByTestId('read-only-reason')).toContainText('This course chat has closed.')
  await expect(page.getByTestId('user-message')).toContainText('question of Ended course')
  await expect(page.getByTestId('chat-expired-view')).toHaveCount(0)
  await expect(page.getByTestId('chat-input')).toHaveCount(0)

  // The download menu opens from the read-only view (saving goes through the browser's save dialog)
  await view.getByTestId('download-button').click()
  await expect(page.getByTestId('download-md')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('download-md')).toHaveCount(0)

  // Delete leaves for a new general chat conversation
  await view.getByTestId('read-only-delete').click()
  await page.getByTestId('conversation-delete-confirm').click()
  await expect(page).toHaveURL('/general?new')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Left course')

  // Without ?conversation= the course behaves as before
  await page.goto('/sandbox')
  await expect(page).toHaveURL(/\/general/)
  await page.goto('/example-course-id')
  await expect(page.getByTestId('chat-expired-view')).toBeVisible()
  await expect(view).toHaveCount(0)
})

studentTest('a conversation opens at its latest message: on load, from the list, from OPFS and on Back', async ({ page }) => {
  studentTest.setTimeout(40_000)
  await page.goto('/test-course-course-id')
  await acceptDisclaimer(page)
  // Seven long conversations (the page scrolls); the next start moves the two oldest to OPFS.
  const ids = Array.from({ length: 7 }, (_, i) => seededConversationId(i + 1))
  await seedConversations(
    page,
    ids.map((id, i) => ({ id, courseId: 'test-course-course-id', title: `Long ${i}`, minutesAgo: ids.length - i })),
  )
  await page.evaluate((ids) => {
    ids.forEach((id, i) => {
      const messages = Array.from({ length: 20 }, (_, n) =>
        n % 2
          ? { role: 'assistant', parts: [{ type: 'text', text: `answer ${n} of Long ${i} ${'lorem ipsum '.repeat(80)}` }] }
          : { role: 'user', content: `question ${n} of Long ${i}` },
      )
      localStorage.setItem(`chat-conversation-${id}`, JSON.stringify({ value: messages, messagesVersion: 2 }))
    })
  }, ids)
  const tierOf = (id: string) =>
    page.evaluate(
      (id) =>
        (JSON.parse(localStorage.getItem('chat-conversations') ?? '{"entries":[]}') as { entries: { id: string; tier: string }[] }).entries.find(
          (entry) => entry.id === id,
        )?.tier,
      id,
    )
  const atLatest = () =>
    page.evaluate(() => {
      const element = document.documentElement
      return element.scrollTop > 0 && element.scrollHeight - element.clientHeight - element.scrollTop <= 3
    })
  const scrollUp = async () => {
    // Over the chat, not the sidebar's list
    await page.mouse.move(800, 400)
    await page.mouse.wheel(0, -3000)
    await expect.poll(atLatest).toBe(false)
  }
  const latestAnswer = (i: number) =>
    page
      .getByTestId('assistant-message')
      .last()
      .filter({ hasText: `answer 19 of Long ${i}` })
  const link = (title: string) =>
    page.getByTestId('conversation-list').getByTestId('conversation-row').filter({ hasText: title }).getByTestId('conversation-link')

  // Loading the page
  await page.goto(`/test-course-course-id?conversation=${ids[6]}`)
  await expect(latestAnswer(6)).toBeVisible()
  await expect.poll(atLatest).toBe(true)
  await expect.poll(() => tierOf(ids[0])).toBe('cold')

  // From the list
  await scrollUp()
  await link('Long 5').click()
  await expect(latestAnswer(5)).toBeVisible()
  await expect.poll(atLatest).toBe(true)

  // A conversation read from OPFS
  await scrollUp()
  await link('Long 0').click()
  await expect(latestAnswer(0)).toBeVisible()
  await expect.poll(atLatest).toBe(true)

  // Back
  await scrollUp()
  await page.goBack()
  await expect(latestAnswer(5)).toBeVisible()
  await expect.poll(atLatest).toBe(true)
})

studentTest('switching conversations leaves the sidebar open or collapsed as it was', async ({ page }) => {
  studentTest.setTimeout(60_000)
  const root = mkdtempSync(join(tmpdir(), 'sidebar-switch-'))
  try {
    await page.goto('/general')
    await acceptDisclaimer(page)
    // The general chat remembers an open file, which is restored when one of its conversations is opened
    const folder = join(root, 'Course notes')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'lecture.md'), '# Lecture\n\nSome text.')
    await page.getByTestId('my-files-button').click()
    const dialog = page.getByRole('dialog', { name: 'My files' })
    await dialog.getByTestId('my-files-input-folder').setInputFiles(folder)
    await expect(dialog.getByTestId('my-files-status')).toContainText('New: 1')
    await dialog.getByRole('button', { name: /^Course notes/ }).click()
    await dialog.getByRole('button', { name: 'Open lecture.md' }).click()
    await expect(page.getByRole('region', { name: 'lecture.md' })).toBeVisible()

    const ids = [1, 2, 3, 4].map(seededConversationId)
    await seedConversations(page, [
      { id: ids[0], courseId: 'test-course-course-id', title: 'Course one', minutesAgo: 1 },
      { id: ids[1], courseId: 'test-course-course-id', title: 'Course two', minutesAgo: 2 },
      { id: ids[2], courseId: 'general', title: 'General three', minutesAgo: 3 },
      { id: ids[3], courseId: 'test-course-course-id', title: 'Course four', minutesAgo: 4 },
    ])
    // Every state the sidebar is rendered in, also between the checks below (none = not rendered)
    await page.addInitScript(() => {
      const w = window as unknown as { sidebarStates: Set<string> }
      w.sidebarStates = new Set()
      // From when the chat has first loaded
      let loaded = false
      new MutationObserver(() => {
        loaded ||= !!document.querySelector('[data-testid="chat-input"]')
        if (!loaded) return
        const open = !!document.querySelector('[data-testid="left-panel-close"]')
        const collapsed = !!document.querySelector('[data-testid="conversations-open-button"]')
        w.sidebarStates.add(open ? 'open' : collapsed ? 'collapsed' : 'none')
      }).observe(document, { subtree: true, childList: true })
    })
    const sidebarStates = () => page.evaluate(() => [...(window as unknown as { sidebarStates: Set<string> }).sidebarStates])
    const clearStates = () => page.evaluate(() => (window as unknown as { sidebarStates: Set<string> }).sidebarStates.clear())
    const answer = (title: string) => page.getByTestId('assistant-message').filter({ hasText: `answer of ${title}` })
    const link = (title: string) =>
      page.getByTestId('conversation-list').getByTestId('conversation-row').filter({ hasText: title }).getByTestId('conversation-link')
    const settle = async (title: string) => {
      await expect(answer(title)).toBeVisible()
      // The file of the general chat is restored asynchronously
      if (title.startsWith('General')) await expect(page.getByRole('region', { name: 'lecture.md' })).toBeVisible()
      await page.waitForTimeout(300)
    }

    await page.goto(`/test-course-course-id?conversation=${ids[0]}`)
    await settle('Course one')
    await expect(page.getByTestId('left-panel-close')).toBeVisible()
    await clearStates()

    // Open: list clicks in the course and to the general chat and back, then Back and forward
    await link('Course two').click()
    await settle('Course two')
    await link('General three').click()
    await settle('General three')
    await link('Course four').click()
    await settle('Course four')
    await page.goBack()
    await settle('General three')
    await page.goBack()
    await settle('Course two')
    await page.goForward()
    await settle('General three')
    await link('Course one').click()
    await settle('Course one')
    expect(await sidebarStates()).toEqual(['open'])
    await expect(page.getByTestId('left-panel-close')).toBeVisible()

    // Collapsed: Back and forward across both courses
    await page.getByTestId('left-panel-close').click()
    await expect(page.getByTestId('conversations-open-button')).toBeVisible()
    await clearStates()
    await page.goBack()
    await settle('General three')
    await page.goBack()
    await settle('Course two')
    await page.goForward()
    await settle('General three')
    await page.goForward()
    await settle('Course one')
    expect(await sidebarStates()).toEqual(['collapsed'])
    await expect(page.getByTestId('conversations-open-button')).toBeVisible()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
