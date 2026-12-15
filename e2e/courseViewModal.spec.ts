import { expect } from '@playwright/test'

import { adminTest as test } from './fixtures'
import { acceptDisclaimer } from './utils/test-helpers'

test.describe('Course view over the course search', () => {
  test('opens over the search page and closes back to it', async ({ page }) => {
    await page.goto('/admin/chatinstancesearch')
    await acceptDisclaimer(page)

    const search = page.getByRole('textbox').first()
    await search.fill('TEST-1234')
    const courseLink = page.locator('#course-view-link-test-course-course-id')
    await courseLink.click()

    // The course view opens as a modal over the search
    await expect(page).toHaveURL(/\/admin\/chatinstancesearch\/course\/test-course-course-id/)
    await expect(page.locator('#course-view-title')).toBeFocused()
    // There is no list of all courses to go back to here
    await expect(page.getByTestId('course-view-back')).toBeHidden()
    await page.getByTestId('course-view-nav-students').click()
    await expect(page).toHaveURL(/\/admin\/chatinstancesearch\/course\/test-course-course-id\/students/)

    // Closing stays on the search, as it was, with focus back on the course's link
    await page.getByTestId('close-modal').click()
    await expect(page).toHaveURL(/\/admin\/chatinstancesearch$/)
    await expect(search).toHaveValue('TEST-1234')
    await expect(courseLink).toBeFocused()
  })
})
