import { expect, Page } from '@playwright/test'

export const acceptDisclaimer = async (page: Page) => {
  const checkbox = page.getByTestId('accept-disclaimer')
  await checkbox.waitFor({ state: 'visible' })
  await checkbox.scrollIntoViewIfNeeded()
  await checkbox.click()

  const submitButton = page.getByTestId('submit-accept-disclaimer')
  await expect(submitButton).toBeEnabled({ timeout: 10000 })
  const accepted = page.waitForResponse((response) => response.url().endsWith('/users/accept-terms') && response.request().method() === 'POST')
  await submitButton.click()
  await accepted
}

export const closeSendPreference = async (page: Page) => {
  const submitButton = page.getByTestId('submit-send-preference')
  await submitButton.click()
  // Wait for the popover's exit transition to finish, otherwise half-faded content lingers in the DOM
  await expect(submitButton).toHaveCount(0)
}

export const sendChatMessage = async (page: Page, message: string) => {
  const chatInput = page.getByTestId('chat-input').first()
  await chatInput.fill(message)
  const sendBtn = page.getByTestId('send-chat-message')
  await sendBtn.click()
}

export const useMockModel = async (page: Page) => {
  await page.getByTestId('model-selector').first().click()
  await page.getByTestId('mock-option').first().click()
}

export const closeSnackbars = async (page: Page) => {
  const closeNotification = page.locator('[data-snackbar-close]')

  if ((await closeNotification.count()) === 0) {
    return
  }

  for (const button of await closeNotification.all()) await button.click()
  await expect(closeNotification).toHaveCount(0)
}

export type SeededConversation = {
  id: string
  courseId: string
  title: string
  courseName?: string
  model?: string
  /** How long ago it was last updated, in minutes. */
  minutesAgo?: number
}

/**
 * Saves conversations in this browser as the conversation history stores them (all in localStorage), each with a
 * question and an answer: `question of <title>` / `answer of <title>`. The page must be on the app's origin; the app
 * reads them on its next load.
 */
export const seedConversations = async (page: Page, conversations: SeededConversation[]) => {
  await page.evaluate((conversations) => {
    const now = Date.now()
    const entries = conversations.map(({ id, courseId, title, courseName, model = 'mock', minutesAgo = 0 }) => ({
      id,
      courseId,
      courseName,
      title,
      titleSource: 'user',
      createdAt: now - minutesAgo * 60_000,
      updatedAt: now - minutesAgo * 60_000,
      model,
      attachedFolders: [],
      tier: 'hot',
    }))
    localStorage.setItem('chat-conversations', JSON.stringify({ version: 1, entries, tombstones: [] }))
    for (const { id, title } of conversations) {
      const messages = [
        { role: 'user', content: `question of ${title}` },
        { role: 'assistant', parts: [{ type: 'text', text: `answer of ${title}` }] },
      ]
      localStorage.setItem(`chat-conversation-${id}`, JSON.stringify({ value: messages, messagesVersion: 2 }))
    }
  }, conversations)
}

/** A conversation id for seeding, `n` < 4096. */
export const seededConversationId = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

/** Expands the course view's prompt list, which opens collapsed when the course has many prompts */
export const expandCoursePrompts = async (page: Page) => {
  const toggle = page.getByTestId('course-prompts-toggle')
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

/**
 * Opens a course's view from the sidebar's courses and prompts button: directly when a prompt of the course is in use,
 * otherwise through the course cards. `chatInstanceId` is the course's internal id.
 */
export const openCourseView = async (page: Page, chatInstanceId = 'test-course') => {
  await page.getByTestId('choose-prompt-button').click()
  const courseView = page.getByTestId('course-view-back')
  await expect(courseView.or(page.getByTestId('courses-open'))).toBeVisible()
  if (!(await courseView.isVisible())) {
    await page.getByTestId('courses-open').click()
    await page.getByTestId(`course-card-${chatInstanceId}`).click()
  }
  await expect(courseView).toBeVisible()
  await expandCoursePrompts(page)
}

/** Opens a course's view from the course cards of the courses and prompts modal. `chatInstanceId` is the course's internal id. */
export const openCourseFromModal = async (page: Page, chatInstanceId: string) => {
  await page.getByTestId('choose-prompt-button').click()
  await page.getByTestId('courses-open').click()
  await page.getByTestId(`course-card-${chatInstanceId}`).click()
  await expect(page.getByTestId('course-view-back')).toBeVisible()
  await expandCoursePrompts(page)
}
