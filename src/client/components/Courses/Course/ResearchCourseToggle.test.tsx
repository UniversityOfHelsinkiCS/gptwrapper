import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const mutate = vi.fn()
const mutation = { mutate, isPending: false }

vi.mock('../../../hooks/useCourseMutation', () => ({
  useSaveDiscussionsMutation: () => mutation,
}))

import en from '../../../locales/en.json'
import { ResearchCourseToggle } from './ResearchCourseToggle'

const switchName = `${en.course.reseachCourse} ${en.course.switchOn}`

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const course = (saveDiscussions: boolean) => ({ courseId: 'cur-1', name: { en: 'Intro', fi: 'Intro', sv: 'Intro' }, saveDiscussions }) as any

const renderToggle = (saveDiscussions: boolean) => {
  render(
    <I18nextProvider i18n={i18n}>
      <ResearchCourseToggle course={course(saveDiscussions)} />
    </I18nextProvider>,
  )
  return screen.getByRole('switch', { name: switchName }) as HTMLInputElement
}

describe('ResearchCourseToggle', () => {
  test('reflects the course research state', () => {
    expect(renderToggle(true).checked).toBe(true)
  })

  test('saves the new state after confirmation', () => {
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)

    fireEvent.click(renderToggle(false))

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Intro'))
    expect(mutate).toHaveBeenCalledWith({ chatId: 'cur-1', saveDiscussions: true }, expect.anything())
  })

  test('does not save when the confirmation is cancelled', () => {
    vi.stubGlobal(
      'confirm',
      vi.fn(() => false),
    )

    fireEvent.click(renderToggle(true))

    expect(mutate).not.toHaveBeenCalled()
  })

  test.each([true, false])('focus goes back to the switch after the confirmation dialog (confirmed: %s)', (confirmed) => {
    const input = renderToggle(false)
    // The browser's own dialog takes the focus, here it is lost to the page's body
    vi.stubGlobal(
      'confirm',
      vi.fn(() => {
        input.blur()
        return confirmed
      }),
    )
    input.focus()
    fireEvent.click(input)

    expect(document.activeElement).toBe(input)
    expect(mutate).toHaveBeenCalledTimes(confirmed ? 1 : 0)
  })

  test('focus is returned to the switch once saving is done, if it was lost meanwhile', () => {
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    )
    const input = renderToggle(false)
    fireEvent.click(input)
    input.blur()

    const { onSettled } = mutate.mock.calls[0][1]
    onSettled()
    expect(document.activeElement).toBe(input)
  })

  test('stays focusable while saving, and ignores changes then', () => {
    mutation.isPending = true
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    const input = renderToggle(false)

    expect(input.disabled).toBe(false)
    expect(input.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(input)
    expect(confirm).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()
    mutation.isPending = false
  })
})
