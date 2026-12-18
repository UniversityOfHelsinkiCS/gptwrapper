import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

const post = vi.hoisted(() => vi.fn())
vi.mock('../../../util/apiClient', () => ({ default: { post } }))
vi.mock('../../common/Snackbar', () => ({ enqueueSnackbar: vi.fn() }))
vi.mock('../../Admin/UserSearch', () => ({ ResponsibilityActionUserSearch: () => <div data-testid="teacher-search" /> }))

import en from '../../../locales/en.json'
import CourseTeachers from './CourseTeachers'
import { enqueueSnackbar } from '../../common/Snackbar'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ resources: { en }, lng: 'en', fallbackLng: 'en', defaultNS: 'common' })
})
afterEach(cleanup)

const teacher = (id: string, lastName: string, createdByUserId: string | null = null) => ({
  id,
  createdByUserId,
  user: { id: `user-${id}`, username: `name-${id}`, last_name: lastName, first_names: 'Anna Maria' },
})

const renderTeachers = (responsibilities: ReturnType<typeof teacher>[], canManage: boolean) => {
  const course = { courseId: 'cur-1', responsibilities } as any
  render(
    <I18nextProvider i18n={i18n}>
      <CourseTeachers course={course} canManage={canManage} />
    </I18nextProvider>,
  )
}

const rows = () => within(screen.getByRole('list', { name: en.course.teachers })).getAllByRole('listitem')

describe('CourseTeachers', () => {
  test('a teacher can remove only those added in Curre', async () => {
    post.mockResolvedValue({ status: 200 })
    renderTeachers([teacher('1', 'Virtanen', 'user-9'), teacher('2', 'Korhonen')], true)

    expect(rows().map((row) => within(row).queryByRole('button') !== null)).toEqual([false, true])
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Virtanen Anna' }))
    fireEvent.click(await screen.findByTestId('confirm-dialog-confirm'))

    await waitFor(() => expect(post).toHaveBeenCalledWith('/courses/cur-1/responsibilities/remove', { username: 'name-1' }))
    await waitFor(() => expect(screen.queryByText('Virtanen Anna')).toBeNull())
    // The snackbar also tells screen readers
    expect(enqueueSnackbar).toHaveBeenCalledWith('Teacher removed: Anna Maria Virtanen', { variant: 'success' })
  })

  test('a student sees the teachers without any actions', () => {
    renderTeachers([teacher('1', 'Virtanen', 'user-9')], false)
    expect(rows()).toHaveLength(1)
    expect(screen.queryByRole('button')).toBeNull()
  })

  test('a long list is shortened, and showing the rest moves focus to the first new teacher', () => {
    renderTeachers(
      ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => teacher(name, name)),
      false,
    )
    expect(rows()).toHaveLength(5)
    // The button tells whose list it shows more of
    const showMore = screen.getByRole('button', { name: 'Show 2 more' })
    expect(document.getElementById(showMore.getAttribute('aria-describedby') ?? '')?.textContent).toBe(en.course.teachers)
    fireEvent.click(showMore)
    expect(rows()).toHaveLength(7)
    expect(document.activeElement).toBe(rows()[5])
  })
})
