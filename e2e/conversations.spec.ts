import { expect } from '@playwright/test'
import { acceptDisclaimer, closeSendPreference, sendChatMessage, useMockModel } from './utils/test-helpers'
import { adminTest, studentTest } from './fixtures'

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

    roleTest('a conversation stays over a reload, New starts an empty one and the bare URL reopens the last one', async ({ page }) => {
      await sendChatMessage(page, 'say first conversation')
      await closeSendPreference(page)
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')
      await expect(page).toHaveURL(conversationUrl)
      const firstUrl = page.url()

      await page.reload()
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')
      await expect(page).toHaveURL(firstUrl)

      await page.getByTestId('new-conversation-button').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page).toHaveURL(/\?new$/)
      await expect(page.getByTestId('user-message')).toHaveCount(0)

      // ?new stays empty over a reload
      await page.reload()
      await expect(page.getByTestId('chat-input').first()).toBeVisible()
      await expect(page.getByTestId('user-message')).toHaveCount(0)

      await sendChatMessage(page, 'say second conversation')
      await expect(page.getByTestId('assistant-message')).toContainText('second conversation')
      await expect(page).toHaveURL(conversationUrl)
      expect(page.url()).not.toBe(firstUrl)
      const secondUrl = page.url()

      // Back returns to the first conversation
      await page.goBack()
      await expect(page).toHaveURL(firstUrl)
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')

      // The bare URL opens the conversation last open in the course
      await page.goto('/test-course-course-id')
      await expect(page).toHaveURL(firstUrl)
      await expect(page.getByTestId('assistant-message')).toContainText('first conversation')
      await page.goto(secondUrl)
      await expect(page.getByTestId('assistant-message')).toContainText('second conversation')
      await page.goto('/test-course-course-id')
      await expect(page).toHaveURL(secondUrl)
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

adminTest('embedded mode keeps one conversation and asks before clearing it', async ({ page }) => {
  await page.goto('/test-course-course-id?embedded=true')
  await acceptDisclaimer(page)
  await useMockModel(page)
  await sendChatMessage(page, 'say embedded hello')
  await closeSendPreference(page)
  await expect(page.getByTestId('assistant-message')).toContainText('embedded hello')
  await expect(page).not.toHaveURL(/conversation=/)

  await page.reload()
  await expect(page.getByTestId('assistant-message')).toContainText('embedded hello')

  await page.getByTestId('new-conversation-button').first().click()
  await page.getByTestId('submit-confirm-reset').click()
  await expect(page.getByTestId('assistant-message')).toHaveCount(0)
  await expect(page).not.toHaveURL(/conversation=|new/)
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

  // Delete the open conversation: a new conversation opens in its place
  await row('Renamed alpha').getByTestId('conversation-menu-button').click()
  await page.getByTestId('conversation-delete').click()
  await page.getByTestId('conversation-delete-confirm').click()
  await expect(rows).toHaveCount(0)
  await expect(page).toHaveURL(/\?new$/)
  await expect(page.getByTestId('user-message')).toHaveCount(0)
  await page.reload()
  await expect(list.getByTestId('conversation-list-empty')).toBeVisible()
})
