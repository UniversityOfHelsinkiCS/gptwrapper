import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const mutateAsync = vi.fn()
const confirm = vi.fn()
const mutation = { mutateAsync, isPending: false }

vi.mock('../../../hooks/useCourseMutation', () => ({ useEditCourseMutation: () => mutation }))
vi.mock('../../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))

import en from '../../../locales/en.json'
import CourseStatusCard from './CourseStatusCard'
import { enqueueSnackbar } from '../../common/Snackbar'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
beforeEach(() => {
  vi.clearAllMocks()
  confirm.mockReturnValue(true)
  // happy-dom has no window.confirm
  window.confirm = confirm
})
afterEach(cleanup)

const card = (status: string, activated: boolean) => (
  <I18nextProvider i18n={i18n}>
    <CourseStatusCard course={{ courseId: 'cur-1', status, activated, activityPeriod: { startDate: '2025-09-01', endDate: '2026-01-13' } } as any} />
  </I18nextProvider>
)

const renderCard = (status: string, activated: boolean) => render(card(status, activated))

const heading = () => screen.getByRole('heading').textContent

describe('CourseStatusCard', () => {
  test.each([true, false])('an ended course tells its closing date and has no button (activated: %s)', (activated) => {
    renderCard('EXPIRED', activated)
    expect(heading()).toBe('Course status: Ended')
    expect(screen.getByText(/ended on 13\.1\.2026/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  test('an active course tells when it closes and can be closed', async () => {
    renderCard('ACTIVATED', true)
    expect(heading()).toBe('Course status: Active')
    expect(screen.getByText(/closes on 13\.1\.2026/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.course.closeCourse }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ activated: false }))
    await waitFor(() => expect(enqueueSnackbar).toHaveBeenCalledWith(en.course.courseClosed, { variant: 'success' }))
  })

  test('an activated course that has not started tells when it opens', () => {
    renderCard('NOT_STARTED', true)
    expect(heading()).toBe('Course status: Active')
    expect(screen.getByText(/opens for students on 1\.9\.2025/)).toBeTruthy()
  })

  test('a closed course can be activated', async () => {
    renderCard('NOT_ACTIVATED', false)
    expect(heading()).toBe('Course status: Closed')
    fireEvent.click(screen.getByRole('button', { name: en.course.activateCourse }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ activated: true }))
    await waitFor(() => expect(enqueueSnackbar).toHaveBeenCalledWith(en.course.courseActivated, { variant: 'success' }))
  })

  test('the same button stays, with its focus, when the course is activated', async () => {
    const { rerender } = renderCard('NOT_ACTIVATED', false)
    const button = screen.getByRole('button', { name: en.course.activateCourse })
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(enqueueSnackbar).toHaveBeenCalled())

    rerender(card('ACTIVATED', true))

    expect(screen.getByRole('button', { name: en.course.closeCourse })).toBe(button)
    expect(document.activeElement).toBe(button)
  })

  test('nothing is saved without a confirmation', () => {
    confirm.mockReturnValue(false)
    renderCard('NOT_ACTIVATED', false)
    fireEvent.click(screen.getByRole('button', { name: en.course.activateCourse }))
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  test('shows the error when saving fails', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('No connection'))
    renderCard('NOT_ACTIVATED', false)
    fireEvent.click(screen.getByRole('button', { name: en.course.activateCourse }))
    expect(await screen.findByText(/No connection/)).toBeTruthy()
  })
})
