import { expect } from '@playwright/test'
import { acceptDisclaimer, closeSendPreference, sendChatMessage, useMockModel } from './utils/test-helpers'
import { adminTest, studentTest, TestByRole } from './fixtures'
import { validModels } from '../src/config'

// Matrix of tests
const testMatrix: { role: keyof typeof TestByRole; courses: (string | undefined)[] }[] = [
  { role: 'student', courses: ['test-course-course-id'] },
  { role: 'teacher', courses: ['test-course-course-id', undefined] },
  // Admins chat over the WebSocket transport
  { role: 'admin', courses: ['test-course-course-id', undefined] },
]

testMatrix.forEach((testConfig) => {
  const test = TestByRole[testConfig.role]

  testConfig.courses.forEach((course) => {
    test.describe(`${course ? `Course` : 'General'} chat test for ${testConfig.role}`, () => {
      test.beforeEach(async ({ page }) => {
        await page.goto(`/${course || ''}`)
        await acceptDisclaimer(page)
      })

      test('Can select model', async ({ page }) => {
        await useMockModel(page)
      })

      test('One message works', async ({ page }) => {
        await useMockModel(page)

        await sendChatMessage(page, 'testinen morjens')

        await closeSendPreference(page)

        await expect(page.getByTestId('user-message')).toContainText('testinen morjens')
        await expect(page.getByTestId('assistant-message')).toContainText('You are calling mock endpoint for streaming mock data')
      })

      test('Multiple messages work', async ({ page }) => {
        await useMockModel(page)

        await sendChatMessage(page, 'say perkele')

        await closeSendPreference(page)

        await expect(page.getByTestId('user-message').first()).toContainText('say perkele')
        await expect(page.getByTestId('assistant-message').first()).toContainText('perkele')

        await sendChatMessage(page, 'say minttuista')

        await expect(page.getByTestId('user-message').nth(1)).toContainText('say minttuista')
        await expect(page.getByTestId('assistant-message').nth(1)).toContainText('minttuista')

        await sendChatMessage(page, 'say settiä')

        await expect(page.getByTestId('user-message').nth(2)).toContainText('say settiä')
        await expect(page.getByTestId('assistant-message').nth(2)).toContainText('settiä')
      })

      test('New conversation opens an empty one without a dialog', async ({ page }) => {
        await useMockModel(page)

        await sendChatMessage(page, 'say minttujam')

        await closeSendPreference(page)

        await expect(page.getByTestId('user-message')).toContainText('say minttujam')
        await expect(page.getByTestId('assistant-message')).toContainText('minttujam')

        await sendChatMessage(page, 'say minttujam2')

        await expect(page.getByTestId('user-message').nth(1)).toContainText('say minttujam2')
        await expect(page.getByTestId('assistant-message').nth(1)).toContainText('minttujam2')

        await page.getByTestId('new-conversation-button').click()

        await expect(page.getByTestId('user-message')).not.toBeVisible()
        await expect(page.getByTestId('assistant-message')).not.toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(page).toHaveURL(/\?new$/)
      })

      test('Can save as email', async ({ page }) => {
        await useMockModel(page)

        await sendChatMessage(page, 'tää tyhjennetään')

        await closeSendPreference(page)

        await expect(page.getByTestId('user-message')).toContainText('tää tyhjennetään')
        await expect(page.getByTestId('assistant-message')).toContainText('OVER', { timeout: 6000 })

        await page.getByTestId('email-button').click()

        await expect(page.getByText('Email sent')).toBeVisible()
      })

      test.skip('Can download as file', async ({ page }) => {
        await useMockModel(page)

        await sendChatMessage(page, 'test download')

        await closeSendPreference(page)

        await expect(page.getByTestId('user-message')).toContainText('test download')
        await expect(page.getByTestId('assistant-message')).toContainText('OVER', { timeout: 6000 })

        // Set up download handler
        const downloadPromise = page.waitForEvent('download')
        await page.getByTestId('download-button').click()

        // Verify download was triggered
        const download = await downloadPromise
        expect(download.suggestedFilename()).toMatch(/currechat-discussion-\d{4}-\d{2}-\d{2}-\d{6}\.md/)

        await expect(page.getByText('File downloaded')).toBeVisible()
      })

      if (!course) {
        test('Every validModel is available in general chat', async ({ page }) => {
          await page.getByTestId('model-selector').first().click()

          await page.getByTestId('more-models-toggle').click()
          for (const { name } of validModels.filter((model) => !model.tags.includes('internal'))) {
            await expect(page.getByTestId(`${name}-option`).first()).toBeVisible()
          }
          // Internal (subagent) models are valid but not offered in the selector
          for (const { name } of validModels.filter((model) => model.tags.includes('internal'))) {
            await expect(page.getByTestId(`${name}-option`)).toHaveCount(0)
          }
        })
      }
    })
  })
})

for (const [role, roleTest] of [
  ['student', studentTest],
  ['admin', adminTest],
] as const) {
  roleTest.describe(`Thinking block for ${role}`, () => {
    roleTest('a reasoning answer shows a collapsed thinking block that opens and closes', async ({ page }) => {
      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await useMockModel(page)

      // The mock model streams reasoning chunks before answering for `think <answer>`
      await sendChatMessage(page, 'think The thought-through answer.')
      // While it streams the block says "Thinking…". The send preference popover hides the rest of the page from
      // the accessibility tree, so the streaming state is checked from the DOM.
      const block = page.getByTestId('thinking-block')
      await expect(block).toHaveAttribute('data-thinking', 'true')
      await expect(block).toContainText('Thinking…')
      await closeSendPreference(page)

      const answer = page.getByTestId('assistant-message')
      await expect(answer).toContainText('The thought-through answer.')
      const toggle = answer.getByRole('button', { name: /^Thought for \d+ s$/ })
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(answer).not.toContainText('mock thinking')

      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      await expect(answer.getByTestId('thinking-content')).toContainText('Reading the question')
      await expect(answer.getByTestId('thinking-content')).toContainText('The user wants a mock answer after some mock thinking.')

      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(answer.getByTestId('thinking-content')).toHaveCount(0)
    })
  })

  roleTest.describe(`Subagent card for ${role}`, () => {
    roleTest("a delegated task shows a collapsed subagent card with the subagent's own output nested in it", async ({ page }) => {
      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await useMockModel(page)

      // The mock model delegates `subagent <task>` to the mock subagent, which writes text and makes a lookup tool call
      await sendChatMessage(page, 'subagent Find the mock facts')
      await closeSendPreference(page)

      const answer = page.getByTestId('assistant-message')
      // The main agent answers with what the subagent found
      await expect(answer).toContainText('The mock lookup found 42 facts')

      const card = answer.getByTestId('subagent-card')
      await expect(card).toHaveAttribute('data-subagent-status', 'ok')
      await expect(card).toContainText('Task: Find the mock facts')
      const toggle = card.getByRole('button', { name: 'Subagent mock_subagent finished' })
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(answer).not.toContainText('Let me look that up.')

      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      const content = card.getByTestId('subagent-content')
      await expect(content).toContainText('Let me look that up.')
      await expect(content.getByRole('group', { name: 'Tool mock_lookup' })).toHaveAttribute('data-tool-status', 'ok')

      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(content).toHaveCount(0)
    })

    roleTest('Retry continues a failed run and keeps what it had done', async ({ page }) => {
      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await useMockModel(page)

      // `flaky <id>` delegates to the mock subagent, then the model call after it fails once (a mock rate limit)
      await sendChatMessage(page, `flaky ${role} ${Date.now()}`)
      await closeSendPreference(page)

      const answer = page.getByTestId('assistant-message')
      await expect(answer).toContainText('Error while generating response: 429 Mock rate limit reached')
      await expect(answer.getByTestId('subagent-card')).toHaveAttribute('data-subagent-status', 'ok')

      await answer.getByRole('button', { name: 'Retry' }).click()

      // The answer keeps the subagent's finished work and the model carries on from there
      await expect(answer).toContainText('Ok! Got some great results from that mock tool call!')
      await expect(answer).not.toContainText('Error while generating response')
      await expect(page.getByTestId('assistant-message')).toHaveCount(1)
      await expect(answer.getByTestId('subagent-card')).toHaveCount(1)
      await expect(answer.getByTestId('subagent-card')).toHaveAttribute('data-subagent-status', 'ok')
    })
  })

  roleTest.describe(`Quiz card for ${role}`, () => {
    roleTest.beforeEach(async ({ page }) => {
      await page.goto('/test-course-course-id')
      await acceptDisclaimer(page)
      await useMockModel(page)
    })

    roleTest('answering a quiz shows the result at once, the agent replies, and the answer survives a reload', async ({ page }) => {
      // The mock model writes a lead-in and calls present_quiz for `quiz`; the turn ends at the quiz
      await sendChatMessage(page, 'quiz')
      await closeSendPreference(page)

      const answer = page.getByTestId('assistant-message').first()
      await expect(answer).toContainText("Let's check what you remember.")
      const card = answer.getByTestId('quiz-card')
      await expect(card).toHaveAttribute('data-quiz-state', 'open')
      await expect(card.getByRole('radiogroup', { name: 'Which of these numbers is a prime number?' })).toBeVisible()

      const submit = card.getByRole('button', { name: 'Submit answer' })
      await expect(submit).toBeDisabled()
      // Keyboard: the radios are one tab stop, arrow keys move the selection
      await card.getByRole('radio', { name: '4', exact: true }).focus()
      await page.keyboard.press('ArrowDown')
      await expect(card.getByRole('radio', { name: '7', exact: true })).toBeChecked()
      // The card has no text field: the explanation is written in the chat box, which asks for it
      await expect(card.getByRole('textbox')).toHaveCount(0)
      const chatInput = page.getByTestId('chat-input')
      await expect(chatInput).toHaveAttribute('placeholder', 'Why did you pick this? (optional)')
      await chatInput.fill('It has no other divisors')
      await submit.click()

      await expect(card).toHaveAttribute('data-quiz-state', 'answered')
      await expect(card.getByTestId('quiz-result')).toHaveAttribute('data-quiz-outcome', 'correct')
      await expect(card.getByTestId('quiz-result')).toContainText('Correct!')
      await expect(card.getByTestId('quiz-result')).toContainText('7 is only divisible by 1 and itself')
      await expect(card.getByRole('radio', { name: /^7/ })).toBeDisabled()
      await expect(card.getByTestId('quiz-explanation')).toContainText('It has no other divisors')
      // Focus stays on the now unusable Submit button, ChatV2 announces the outcome
      await expect(submit).toBeFocused()
      await expect(submit).toHaveAttribute('aria-disabled', 'true')
      await expect(chatInput).toHaveValue('')
      await expect(chatInput).toHaveAttribute('placeholder', 'Type your message here...')

      // The answer is sent as a user message and the agent continues
      await expect(page.getByTestId('user-message')).toHaveCount(1)
      await expect(page.getByTestId('assistant-message').nth(1)).toContainText('Thanks for answering the quiz! Result: correct.')

      await page.reload()
      const reloaded = page.getByTestId('quiz-card')
      await expect(reloaded).toHaveAttribute('data-quiz-state', 'answered')
      await expect(reloaded.getByRole('radio', { name: /^7/ })).toBeChecked()
      await expect(reloaded.getByTestId('quiz-result')).toContainText('Correct!')
      await expect(reloaded.getByRole('button', { name: 'Submit answer' })).toHaveCount(0)
    })

    roleTest('"I don\'t know" clears the other options in a multi-select quiz and is answered as not knowing', async ({ page }) => {
      await sendChatMessage(page, 'quiz multi')
      await closeSendPreference(page)

      const card = page.getByTestId('quiz-card')
      const group = card.getByRole('group', { name: 'Which of these numbers are even?' })
      await group.getByRole('checkbox', { name: '2', exact: true }).check()
      await group.getByRole('checkbox', { name: '4', exact: true }).check()
      await group.getByRole('checkbox', { name: "I don't know" }).check()
      await expect(group.getByRole('checkbox', { name: '2', exact: true })).not.toBeChecked()
      await expect(group.getByRole('checkbox', { name: '4', exact: true })).not.toBeChecked()

      // Send in the chat box answers the quiz too, with the chat box text as what is unclear
      const chatInput = page.getByTestId('chat-input')
      await expect(chatInput).toHaveAttribute('placeholder', 'What part is unclear? (optional)')
      await chatInput.fill('What does even mean?')
      await page.getByTestId('send-chat-message').click()

      await expect(card.getByTestId('quiz-result')).toHaveAttribute('data-quiz-outcome', 'idk')
      await expect(card.getByTestId('quiz-result')).toContainText('No problem, here is the answer.')
      await expect(page.getByTestId('user-message')).toHaveCount(1)
      await expect(page.getByTestId('assistant-message').nth(1)).toContainText('Result: did not know.')
      await expect(card.getByTestId('quiz-explanation')).toContainText('What does even mean?')
    })

    roleTest('Send with an empty chat box answers a quiz without explanation, and without a picked option the text is a message', async ({ page }) => {
      await sendChatMessage(page, 'quiz')
      await closeSendPreference(page)

      const card = page.getByTestId('quiz-card')
      const chatInput = page.getByTestId('chat-input')
      const send = page.getByTestId('send-chat-message')
      await expect(chatInput).toHaveAttribute('placeholder', 'Type your message here...')
      await expect(send).toBeDisabled()

      await card.getByRole('radio', { name: '7', exact: true }).check()
      await expect(send).toBeEnabled()
      await send.click()
      await expect(card).toHaveAttribute('data-quiz-state', 'answered')
      await expect(card.getByTestId('quiz-result')).toHaveAttribute('data-quiz-outcome', 'correct')
      await expect(card.getByTestId('quiz-explanation')).toHaveCount(0)
      await expect(page.getByTestId('assistant-message').nth(1)).toContainText('Thanks for answering the quiz! Result: correct.')

      // A new quiz left unanswered: a typed message is an ordinary message and the quiz is not answered
      await sendChatMessage(page, 'quiz')
      const second = page.getByTestId('quiz-card').nth(1)
      await expect(second).toHaveAttribute('data-quiz-state', 'open')
      await sendChatMessage(page, 'never mind')
      await expect(second).toHaveAttribute('data-quiz-state', 'closed')
      await expect(second).toContainText('Not answered')
      await expect(page.getByTestId('user-message').last()).toContainText('never mind')
    })

    roleTest('regenerating the reply to an answer keeps the quiz answered, and a new quiz is open again', async ({ page }) => {
      await sendChatMessage(page, 'quiz')
      await closeSendPreference(page)

      const card = page.getByTestId('quiz-card')
      await card.getByRole('radio', { name: '4', exact: true }).check()
      // The mock model fails its reply to an answer whose explanation contains `fail`
      await page.getByTestId('chat-input').fill('fail this reply')
      await card.getByRole('button', { name: 'Submit answer' }).click()
      await expect(card.getByTestId('quiz-result')).toHaveAttribute('data-quiz-outcome', 'incorrect')

      const reply = page.getByTestId('assistant-message').nth(1)
      await expect(reply).toContainText('Error while generating response')
      await reply.getByRole('button', { name: 'Retry' }).click()
      // The retry resends the history up to the quiz answer (the deterministic mock fails it again): the quiz
      // stays answered (its answer message is hidden), and the reply is replaced, not added
      await expect(page.getByTestId('assistant-message').nth(1).getByRole('button', { name: 'Retry' })).toBeVisible()
      await expect(page.getByTestId('assistant-message')).toHaveCount(2)
      await expect(page.getByTestId('user-message')).toHaveCount(1)
      await expect(card).toHaveAttribute('data-quiz-state', 'answered')
      await expect(card.getByTestId('quiz-result')).toHaveAttribute('data-quiz-outcome', 'incorrect')

      // Asking again gives a new quiz (the mock reuses its call id), which is open while the old one stays answered
      await sendChatMessage(page, 'quiz')
      const cards = page.getByTestId('quiz-card')
      await expect(cards).toHaveCount(2)
      await expect(cards.nth(0)).toHaveAttribute('data-quiz-state', 'answered')
      await expect(cards.nth(1)).toHaveAttribute('data-quiz-state', 'open')
    })
  })
}

adminTest.describe('Chat transport', () => {
  adminTest('an admin chats over the WebSocket, not the HTTP stream', async ({ page }) => {
    const sockets: string[] = []
    const httpStreams: string[] = []
    page.on('websocket', (ws) => sockets.push(ws.url()))
    page.on('request', (request) => {
      if (request.url().includes('/api/ai/v4/stream')) httpStreams.push(request.url())
    })

    await page.goto('/test-course-course-id')
    await acceptDisclaimer(page)
    await useMockModel(page)
    await sendChatMessage(page, 'say over the socket')
    await closeSendPreference(page)
    await expect(page.getByTestId('assistant-message')).toContainText('over the socket')
    await sendChatMessage(page, 'say again')
    await expect(page.getByTestId('assistant-message').nth(1)).toContainText('again')

    // One socket per tab, reused for the second message
    expect(sockets.filter((url) => url.includes('/api/ai/v4/ws'))).toHaveLength(1)
    expect(httpStreams).toEqual([])
  })

  adminTest('embedded mode chats over HTTP', async ({ page }) => {
    const sockets: string[] = []
    page.on('websocket', (ws) => sockets.push(ws.url()))
    const httpStream = page.waitForRequest((request) => request.url().includes('/api/ai/v4/stream'))

    await page.goto('/test-course-course-id?embedded=true')
    await acceptDisclaimer(page)
    await useMockModel(page)
    await sendChatMessage(page, 'say embedded')
    await httpStream
    await closeSendPreference(page)
    await expect(page.getByTestId('assistant-message')).toContainText('embedded')
    expect(sockets.filter((url) => url.includes('/api/ai/v4/ws'))).toEqual([])
  })
})
