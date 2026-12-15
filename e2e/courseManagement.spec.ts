import { expect } from '@playwright/test'
import { teacherTest as test } from './fixtures'
import { acceptDisclaimer } from './utils/test-helpers'

/**
 * Each worker gets its own Closed course seeded via reset-test-data's opt-in
 * `seedActivationCourse` flag, so the activation toggle can mutate usageLimit
 * without racing other workers or leaking into other specs.
 */
test.describe('Course management (course view)', () => {
  test.beforeEach(async ({ page }) => {
    const testUserIdx = test.info().workerIndex

    // Seed the per-worker activation course + known student on top of the default reset.
    await page.request.post('/api/test/reset-test-data', {
      data: { testUserIdx, testUserRole: 'teacher', seedActivationCourse: true },
    })

    // window.confirm on activate/deactivate — always accept.
    page.on('dialog', (dialog) => dialog.accept())

    await page.goto('/general')
    await acceptDisclaimer(page)
  })

  const openActivationCourse = async (page: import('@playwright/test').Page, testUserIdx: number) => {
    await page.getByTestId('choose-prompt-button').click()
    await page.getByTestId('courses-open').click()
    await page.getByTestId(`course-card-activation-test-${testUserIdx}`).click()
    await expect(page.getByTestId('course-view-back')).toBeVisible()
  }

  test('teacher can activate and deactivate a course', async ({ page }) => {
    const testUserIdx = test.info().workerIndex
    await openActivationCourse(page, testUserIdx)

    await page.getByTestId('course-view-nav-settings').click()
    const statusChip = page.getByTestId('course-status-chip')

    // Seeded Closed.
    await expect(statusChip).toHaveAttribute('data-active', 'false')

    // Activate -> becomes active.
    await page.getByTestId('course-activate-button').click()
    await expect(statusChip).toHaveAttribute('data-active', 'true')

    // Deactivate -> back to closed.
    await page.getByTestId('course-deactivate-button').click()
    await expect(statusChip).toHaveAttribute('data-active', 'false')
  })

  test('teacher can open student discussions', async ({ page }) => {
    const testUserIdx = test.info().workerIndex
    await openActivationCourse(page, testUserIdx)

    await page.getByTestId('course-view-nav-settings').click()
    const discussionsDialog = page.getByTestId('course-discussions-dialog')
    await expect(discussionsDialog).toBeHidden()

    await page.getByTestId('open-course-discussions-button').click()
    await expect(discussionsDialog).toBeVisible()
  })

  test('student table shows the enrolled student', async ({ page }) => {
    const testUserIdx = test.info().workerIndex
    await openActivationCourse(page, testUserIdx)

    await page.getByTestId('course-view-nav-students').click()
    const studentsTable = page.getByTestId('students-table')
    await expect(studentsTable).toBeVisible()
    await expect(studentsTable).toContainText('Testiopiskelija')
    await expect(studentsTable).toContainText(`TESTSTUD-${testUserIdx}`)
  })

  test('teacher opens the course view from the course cards and goes back to them', async ({ page }) => {
    await page.goto('/test-course-course-id')
    // Not through openCourseView, which expands the prompt list and so moves focus
    await page.getByTestId('choose-prompt-button').click()
    await page.getByTestId('courses-open').click()
    await page.getByTestId('course-card-test-course').click()

    // Focus moves to the course's name
    await expect(page.locator('#course-view-title')).toBeFocused()
    await expect(page.getByTestId('course-prompts-open')).toBeVisible()
    await expect(page.getByTestId('course-view-nav-settings')).toBeVisible()
    await expect(page.getByTestId('course-view-nav-students')).toBeVisible()
    // Teachers who are not admins do not get the admin section
    await expect(page.getByTestId('course-view-nav-admin')).toBeHidden()

    // Back to the cards, focus on the card of the course
    await page.getByTestId('course-view-back').click()
    await expect(page.getByTestId('course-card-gallery')).toBeVisible()
    await expect(page.getByTestId('course-card-test-course')).toBeFocused()

    // Closing the modal returns focus to the sidebar button that opened it
    await page.getByTestId('close-modal').click()
    await expect(page.getByTestId('choose-prompt-button')).toBeFocused()
  })
})
