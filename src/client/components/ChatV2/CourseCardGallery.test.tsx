import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

// a stable reference, the gallery reads it on every render
const currentUser = vi.hoisted(() => ({ user: { id: 'teacher-1', isAdmin: false, isEmployee: true } }))
vi.mock('../../hooks/useCurrentUser', () => ({ default: () => currentUser }))

import en from '../../locales/en.json'
import CourseCardGallery, { courseCardButtonId, sortCourses } from './CourseCardGallery'

const i18n = i18next.createInstance()

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    resources: { en },
    lng: 'en',
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  })
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  currentUser.user = { id: 'teacher-1', isAdmin: false, isEmployee: true }
})

const course = (id: string, overrides: Record<string, unknown> = {}) =>
  ({
    id,
    courseId: `cur-${id}`,
    name: { en: `Course ${id}`, fi: `Kurssi ${id}`, sv: `Kurs ${id}` },
    courseUnits: [{ code: `TKT-${id}` }],
    activityPeriod: { startDate: '2026-09-01', endDate: '2026-12-31' },
    status: 'ACTIVATED',
    accessLevel: 'STUDENT',
    prompts: [],
    ...overrides,
  }) as any

const renderGallery = (courses: any[], onOpen = vi.fn()) => {
  render(
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <CourseCardGallery courses={courses} onOpen={onOpen} />
      </I18nextProvider>
    </MemoryRouter>,
  )
  return onOpen
}

describe('CourseCardGallery', () => {
  test('always shows the activity period on the cards, and in their names', () => {
    renderGallery([course('a'), course('b', { activityPeriod: { startDate: '2025-01-10', endDate: '2026-05-31' } })])

    expect(screen.getByTestId('course-card-period-a').textContent).toBe('01.09. – 31.12.2026')
    expect(screen.getByTestId('course-card-period-b').textContent).toBe('10.01.2025 – 31.05.2026')
    expect(screen.getByTestId('course-card-a').getAttribute('aria-label')).toContain('01.09. – 31.12.2026')
  })

  test('tells the status in text, not by colour alone', () => {
    renderGallery([course('a'), course('b', { status: 'NOT_ACTIVATED' })])

    expect(screen.getByTestId('course-card-a').getAttribute('aria-label')).toContain(en.course.statusActive)
    expect(screen.getByTestId('course-card-b').getAttribute('aria-label')).toContain(en.course.statusClosed)
    expect(screen.getAllByText(en.course.statusClosed).length).toBe(1)
  })

  test('lists workspaces in their own section', () => {
    renderGallery([course('a'), course('w', { courseUnits: [] })])

    const workspaces = screen.getByRole('list', { name: en.settings.workspace })
    expect(within(workspaces).getByTestId('course-card-w')).toBeTruthy()
    expect(within(workspaces).queryByTestId('course-card-a')).toBeNull()
  })

  test('hides ended courses until the filter shows them', () => {
    renderGallery([course('a'), course('old', { status: 'EXPIRED' })])

    expect(screen.queryByTestId('course-card-old')).toBeNull()

    fireEvent.click(screen.getByTestId('course-filter-button'))
    fireEvent.click(screen.getByTestId('filter-show-ended').querySelector('input') as HTMLInputElement)

    expect(screen.getByTestId('course-card-old')).toBeTruthy()
  })

  test('opens a course from its card button', () => {
    const teacherCourse = course('a', { accessLevel: 'FULL' })
    const onOpen = renderGallery([teacherCourse])

    const button = document.getElementById(courseCardButtonId(teacherCourse)) as HTMLElement
    fireEvent.click(button)

    expect(onOpen).toHaveBeenCalledWith(teacherCourse)
  })

  const cardOrder = () => screen.getAllByTestId(/^course-card-(?!period|gallery)/).map((card) => card.getAttribute('data-testid')?.replace('course-card-', ''))

  test('sorts by name by default, whatever the status', () => {
    renderGallery([course('c'), course('a', { status: 'NOT_ACTIVATED' }), course('b'), course('f'), course('e'), course('d')])

    expect(cardOrder()).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(screen.getByTestId('course-sort-name').getAttribute('aria-pressed')).toBe('true')
  })

  test('always offers teachers the choice of order', () => {
    renderGallery([course('b'), course('a')])

    expect(screen.getByTestId('course-sort')).toBeTruthy()
  })

  test('offers a student no choice of order for five courses or fewer, and shows them in name order', () => {
    currentUser.user = { id: 'student-1', isAdmin: false, isEmployee: false }
    const spring = { startDate: '2026-01-10', endDate: '2026-05-31' }
    const autumn = { startDate: '2026-09-01', endDate: '2026-12-31' }
    // Even if period order was chosen earlier, with more courses
    localStorage.setItem('courseCards.sortOrder', JSON.stringify({ value: 'period' }))
    renderGallery([course('b', { activityPeriod: autumn }), course('a', { activityPeriod: spring }), course('c', { activityPeriod: autumn })])

    expect(screen.queryByTestId('course-sort')).toBeNull()
    expect(cardOrder()).toEqual(['a', 'b', 'c'])
  })

  test('sorts by course period, earliest first and by name within the same period, and remembers the choice', () => {
    const spring = { startDate: '2026-01-10', endDate: '2026-05-31' }
    const autumn = { startDate: '2026-09-01', endDate: '2026-12-31' }
    const courses = [
      course('b', { activityPeriod: spring }),
      course('d', { activityPeriod: autumn }),
      course('a', { activityPeriod: spring }),
      course('c', { activityPeriod: autumn }),
      course('f', { activityPeriod: spring }),
      course('e', { activityPeriod: autumn }),
    ]
    renderGallery(courses)

    fireEvent.click(screen.getByTestId('course-sort-period'))

    expect(cardOrder()).toEqual(['a', 'b', 'f', 'c', 'd', 'e'])
    expect(screen.getByTestId('course-sort-period').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('status').textContent).toBe(en.accessibility.coursesSortedByPeriod)

    cleanup()
    renderGallery(courses)
    expect(cardOrder()).toEqual(['a', 'b', 'f', 'c', 'd', 'e'])
  })

  test('keeps an order selected when the selected button is pressed again', () => {
    renderGallery([course('b'), course('a'), course('d'), course('c'), course('f'), course('e')])

    fireEvent.click(screen.getByTestId('course-sort-name'))
    fireEvent.click(screen.getByTestId('course-sort-name'))

    expect(screen.getByTestId('course-sort-name').getAttribute('aria-pressed')).toBe('true')
    expect(cardOrder()).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })
})

describe('CourseCardGallery sections', () => {
  test('puts each section’s cards in a group named by the section, for screen readers', () => {
    renderGallery([course('a'), course('w', { courseUnits: [] })])

    const realisations = screen.getByRole('group', { name: en.settings.courseRealisations })
    const workspaces = screen.getByRole('group', { name: en.settings.workspace })
    expect(within(realisations).getByTestId('course-card-a')).toBeTruthy()
    expect(within(workspaces).getByTestId('course-card-w')).toBeTruthy()
  })
})

describe('CourseCardGallery prompts filter', () => {
  const prompt = { id: 'p-1', name: 'Alustus' }

  test('shows only courses with prompts when chosen, and remembers it', () => {
    const courses = [course('a', { prompts: [prompt] }), course('b'), course('w', { courseUnits: [], prompts: [prompt] })]
    renderGallery(courses)

    fireEvent.click(screen.getByTestId('course-filter-button'))
    fireEvent.click(screen.getByTestId('filter-only-with-prompts').querySelector('input') as HTMLInputElement)

    expect(screen.getByTestId('course-card-a')).toBeTruthy()
    expect(screen.getByTestId('course-card-w')).toBeTruthy()
    expect(screen.queryByTestId('course-card-b')).toBeNull()

    cleanup()
    renderGallery(courses)
    expect(screen.queryByTestId('course-card-b')).toBeNull()
  })

  test('tells when the filter hides every course', () => {
    renderGallery([course('a'), course('b')])

    fireEvent.click(screen.getByTestId('course-filter-button'))
    fireEvent.click(screen.getByTestId('filter-only-with-prompts').querySelector('input') as HTMLInputElement)

    expect(screen.getByTestId('course-cards-empty').textContent).toBe(en.settings.noCoursesWithPrompts)
  })

  test('is offered to students too, without the staff status filters', () => {
    currentUser.user = { id: 'student-1', isAdmin: false, isEmployee: false }
    renderGallery([course('a')])

    fireEvent.click(screen.getByTestId('course-filter-button'))

    expect(screen.getByTestId('filter-only-with-prompts')).toBeTruthy()
    expect(screen.queryByTestId('filter-show-inactive')).toBeNull()
    expect(screen.queryByTestId('filter-show-ended')).toBeNull()
  })
})

describe('sortCourses', () => {
  test('puts courses without an activity period last', () => {
    const sorted = sortCourses([course('x', { activityPeriod: undefined }), course('y'), course('w', { activityPeriod: undefined })], 'period', 'en')

    expect(sorted.map((c) => c.id)).toEqual(['y', 'w', 'x'])
  })

  test('puts a course starting on 31.8. before one starting on 24.10.', () => {
    const sorted = sortCourses(
      [
        course('late', { activityPeriod: { startDate: '2026-10-24', endDate: '2026-12-18' } }),
        course('early', { activityPeriod: { startDate: '2026-08-31', endDate: '2026-12-18' } }),
      ],
      'period',
      'en',
    )

    expect(sorted.map((c) => c.id)).toEqual(['early', 'late'])
  })

  test('orders courses of the same start date by end date, the one ending first first', () => {
    const sorted = sortCourses(
      [
        course('b', { activityPeriod: { startDate: '2026-09-01', endDate: '2026-12-31' } }),
        course('a', { activityPeriod: { startDate: '2026-09-01', endDate: '2026-10-31' } }),
      ],
      'period',
      'en',
    )

    expect(sorted.map((c) => c.id)).toEqual(['a', 'b'])
  })
})
