import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

// hook results must be stable references
const enrolments = vi.hoisted(() => ({
  data: [
    { id: 'e-1', user: { id: 'u-1', username: 'a', last_name: 'Virtanen', first_names: 'Ville', student_number: '0111' } },
    { id: 'e-2', user: { id: 'u-2', username: 'b', last_name: 'Korhonen', first_names: 'Kaisa', student_number: '0222' } },
    { id: 'e-3', user: { id: 'u-3', username: 'c', last_name: 'Aalto', first_names: 'Aino', student_number: '0333' } },
  ],
}))
const statistics = vi.hoisted(() => ({
  stats: {
    average: 2000,
    usagePercentage: 2 / 3,
    usages: [
      { dataValues: { id: 'us-1', userId: 'u-1', usageCount: 50, totalUsageCount: 3000 } },
      { dataValues: { id: 'us-2', userId: 'u-2', usageCount: 0, totalUsageCount: 1000 } },
    ],
  },
  refetch: async () => {},
}))
const promptUsages = vi.hoisted(() => ({ data: [] }))

vi.mock('../../../hooks/useCourse', () => ({
  useCourseEnrolments: () => enrolments,
  useCourseStatistics: () => statistics,
  useCoursePromptUsages: () => promptUsages,
}))
vi.mock('../../../hooks/useUsageEnforcement', () => ({ useTokensEnforced: () => true }))
vi.mock('../../../hooks/useChatInstanceUsageMutation', () => ({ useResetChatInstanceUsageMutation: () => ({ mutateAsync: async () => {} }) }))
const post = vi.hoisted(() => vi.fn())
vi.mock('../../../util/apiClient', () => ({ default: { post } }))
vi.mock('../../../util/queryClient', () => ({ default: { invalidateQueries: () => {} } }))
vi.mock('../../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))
vi.mock('../../Admin/UserSearch', () => ({ EnrolmentActionUserSearch: () => null }))
vi.mock('../../Courses/Course/PromptUsageHistogram', () => ({ default: () => null }))

import en from '../../../locales/en.json'
import CourseStudents from './CourseStudents'
import { enqueueSnackbar } from '../../common/Snackbar'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common', interpolation: { escapeValue: false } })
})
afterEach(cleanup)

const course = { courseId: 'cur-1', courseUnits: [{ code: 'TKT1' }], activityPeriod: { startDate: '2026-09-01', endDate: '2026-12-31' } } as any

const renderStudents = (isAdmin = false, shownCourse = course) =>
  render(
    <I18nextProvider i18n={i18n}>
      <CourseStudents course={shownCourse} isAdmin={isAdmin} />
    </I18nextProvider>,
  )

const rowIds = () => screen.queryAllByTestId(/^student-row-/).map((row) => row.getAttribute('data-testid'))

describe('CourseStudents', () => {
  test('shows the statistics of the course', () => {
    renderStudents()
    const stats = within(screen.getByTestId('students-stats-container'))
    expect(stats.getByText('66.7%')).toBeTruthy()
    expect(stats.getByText('2 / 3 students')).toBeTruthy()
    expect(stats.getByText('2,000')).toBeTruthy()
    // One student has used tokens this week
    expect(stats.getByText(en.course.activeThisWeek).nextSibling?.textContent).toBe('1')
  })

  test('compares the total usage to the average only for those who have used tokens', () => {
    renderStudents()
    expect(within(screen.getByTestId('student-row-u-1')).getByText('150% of the course average')).toBeTruthy()
    expect(within(screen.getByTestId('student-row-u-3')).queryByText(/of the course average/)).toBeNull()
  })

  test('sorts by name first and by usage on request', () => {
    renderStudents()
    expect(rowIds()).toEqual(['student-row-u-3', 'student-row-u-2', 'student-row-u-1'])
    fireEvent.click(screen.getByTestId('sort-by-total-usage'))
    fireEvent.click(screen.getByTestId('sort-by-total-usage'))
    expect(rowIds()).toEqual(['student-row-u-1', 'student-row-u-2', 'student-row-u-3'])
  })

  test('search tells how many students are shown, and clearing it returns focus to the field', () => {
    renderStudents()
    const search = screen.getByLabelText(en.course.searchStudents)
    expect(screen.queryByRole('button', { name: en.stats.clearSearch })).toBeNull()

    fireEvent.change(search, { target: { value: '0222' } })
    expect(rowIds()).toEqual(['student-row-u-2'])
    expect(screen.getAllByText('Showing 1 / 3 students').length).toBeGreaterThan(0)

    const clear = screen.getByRole('button', { name: en.stats.clearSearch })
    expect(clear.getAttribute('aria-describedby')).toBe('students-header')
    expect(document.getElementById('students-header')?.textContent).toBe(en.course.students)
    fireEvent.click(clear)
    expect(rowIds()).toHaveLength(3)
    expect(document.activeElement).toBe(search)
  })

  test('removing a student of a custom course is announced', async () => {
    post.mockResolvedValue({ status: 200 })
    renderStudents(true, { ...course, courseUnits: [] })

    fireEvent.click(screen.getByRole('button', { name: 'Remove: Virtanen Ville' }))
    fireEvent.click(await screen.findByTestId('confirm-dialog-confirm'))

    await vi.waitFor(() => expect(enqueueSnackbar).toHaveBeenCalledWith('Student removed: Ville Virtanen', { variant: 'success' }))
    expect(post).toHaveBeenCalledWith('/courses/cur-1/enrolments/remove', { username: 'a' })
  })

  test('only an admin can reset the weekly usage, of those who have any', () => {
    renderStudents()
    expect(screen.queryByTestId('reset-usage-u-1')).toBeNull()
    cleanup()
    renderStudents(true)
    expect(screen.getByTestId('reset-usage-u-1')).toBeTruthy()
    expect(screen.queryByTestId('reset-usage-u-2')).toBeNull()
  })
})
