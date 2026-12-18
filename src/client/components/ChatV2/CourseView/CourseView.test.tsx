import { cleanup, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

// hook results must be stable references; tests change their data in place
const courseQuery = vi.hoisted(() => ({ data: undefined as any, isLoading: false, isError: false, refetch: () => {} }))
const currentUser = vi.hoisted(() => ({ user: { id: 'user-1', isAdmin: false } as any }))

vi.mock('@shared/prompt', () => ({ isPromptDraft: () => false, isPromptScheduled: () => false }))
vi.mock('../../../util/apiClient', () => ({ default: {}, getApiErrorMessage: () => undefined }))
const enrolmentsQuery = vi.hoisted(() => ({ data: [{ id: 'e-1' }, { id: 'e-2' }] }))
const noEnrolments = vi.hoisted(() => ({ data: undefined }))
vi.mock('../../../hooks/useCourse', () => ({
  default: () => courseQuery,
  useCourseEnrolments: (_courseId: string, enabled: boolean) => (enabled ? enrolmentsQuery : noEnrolments),
}))
vi.mock('../../../hooks/useCurrentUser', () => ({ default: () => currentUser }))
vi.mock('../../../hooks/useUsageEnforcement', () => ({ useTokensEnforced: () => false }))
vi.mock('../../Courses/Course/CourseActivityPeriodEditor', () => ({ CourseActivityPeriodEditor: () => <div data-testid="activity-period-editor" /> }))
vi.mock('../../Courses/Course/ResearchCourseToggle', () => ({ ResearchCourseToggle: () => <div data-testid="research-toggle" /> }))
vi.mock('../../Courses/Course/CourseTokenLimitEditor', () => ({ CourseTokenLimitEditor: () => null }))
vi.mock('../../Courses/Course/CourseBudgetBonusEditor', () => ({ CourseBudgetBonusEditor: () => null }))
vi.mock('./CourseDiscussions', () => ({ default: () => null }))
vi.mock('./CourseStatusCard', () => ({ default: () => <div data-testid="course-status-card" /> }))
vi.mock('./CourseTeachers', () => ({ default: () => null }))
vi.mock('./CourseStudents', () => ({ default: () => <div data-testid="course-students" /> }))
const promptState = vi.hoisted(() => ({ activePrompt: undefined, selectPrompt: () => {}, handleChangePrompt: () => {}, deletePromptMutation: async () => {} }))
vi.mock('../PromptState', () => ({ usePromptState: () => promptState }))

import en from '../../../locales/en.json'
import { PromptEditorState } from '../../Prompt/context'
import CourseView, { CourseViewIndex } from './CourseView'
import CourseSettingsTab from './CourseSettingsTab'
import CourseStudentsTab from './CourseStudentsTab'
import CourseAdminTab from './CourseAdminTab'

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
  courseQuery.data = undefined
  currentUser.user = { id: 'user-1', isAdmin: false }
})

const course = (accessLevel: string) => ({
  id: 'ci-1',
  courseId: 'cur-1',
  name: { en: 'Intro', fi: 'Intro', sv: 'Intro' },
  courseUnits: [{ code: 'TKT10003' }],
  activityPeriod: { startDate: '2026-09-01', endDate: '2026-12-31' },
  status: 'ACTIVATED',
  activated: true,
  accessLevel,
  responsibilities: [],
  prompts: [],
})

const editorState = { hasChanges: false, setHasChanges: () => {}, cacheKey: '', setCacheKey: () => {} }

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <I18nextProvider i18n={i18n}>
        <PromptEditorState.Provider value={editorState as any}>
          <Routes>
            <Route path="/:courseId/course/:viewCourseId" element={<CourseView />}>
              <Route index element={<CourseViewIndex />} />
              <Route path="prompts" element={<div data-testid="prompts-tab" />} />
              <Route path="settings" element={<CourseSettingsTab />} />
              <Route path="students" element={<CourseStudentsTab />} />
              <Route path="admin" element={<CourseAdminTab />} />
            </Route>
          </Routes>
        </PromptEditorState.Provider>
      </I18nextProvider>
    </MemoryRouter>,
  )

const navNames = () => screen.queryAllByTestId(/^course-view-nav-/).map((item) => item.textContent)

describe('CourseView sections', () => {
  test('a student gets the course information but not the teachers’ sections, and is sent there from them', () => {
    courseQuery.data = course('STUDENT')
    renderAt('/general/course/cur-1/students')

    expect(navNames()).toEqual([en.course.courseInfo])
    const info = screen.getByRole('region', { name: en.course.courseInfo })
    // The course code and activity period are under the section's heading, not the course's name
    expect(within(info).getByText('TKT10003')).toBeTruthy()
    expect(screen.getAllByText('TKT10003')).toHaveLength(1)
    expect(screen.queryByTestId('activity-period-editor')).toBeNull()
    expect(screen.queryByTestId('course-status-card')).toBeNull()
    expect(screen.queryByText(en.course.discussionSaving)).toBeNull()
    expect(screen.queryByTestId('course-students')).toBeNull()
  })

  test('only students are told that a research course saves their discussions', () => {
    courseQuery.data = { ...course('STUDENT'), saveDiscussions: true }
    renderAt('/general/course/cur-1/settings')
    expect(screen.getByRole('heading', { name: en.course.discussionSaving })).toBeTruthy()
    cleanup()

    courseQuery.data = { ...course('FULL'), saveDiscussions: true }
    renderAt('/general/course/cur-1/settings')
    expect(screen.getByTestId('course-status-card')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: en.course.discussionSaving })).toBeNull()
  })

  test('a teacher gets the settings and students but not the admin section', () => {
    courseQuery.data = course('FULL')
    renderAt('/general/course/cur-1/settings')

    // The number of students is in its button, and screen readers are told what it counts
    expect(navNames()).toEqual([en.course.infoAndSettings, `${en.course.students}22 students`])
    expect(screen.getByRole('button', { name: `${en.course.students} 2 students` })).toBeTruthy()
    expect(screen.getByTestId('activity-period-editor')).toBeTruthy()
    expect(screen.getByRole('region', { name: en.course.infoAndSettings })).toBeTruthy()
    expect(screen.getByTestId('course-view-nav-settings').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('course-view-nav-students').getAttribute('aria-pressed')).toBe('false')
  })

  test('a teacher is sent from the admin section to the course information', () => {
    courseQuery.data = course('FULL')
    renderAt('/general/course/cur-1/admin')

    expect(screen.getByTestId('activity-period-editor')).toBeTruthy()
    expect(screen.queryByTestId('research-toggle')).toBeNull()
  })

  test('an admin gets the admin section too, marked as admin-only', () => {
    currentUser.user = { id: 'admin-1', isAdmin: true }
    courseQuery.data = course('FULL')
    renderAt('/general/course/cur-1/admin')

    expect(navNames()).toEqual([en.course.infoAndSettings, `${en.course.students}22 students`, en.common.admin])
    expect(screen.getByTestId('research-toggle')).toBeTruthy()
    expect(screen.getByRole('region', { name: en.common.admin })).toBeTruthy()
    expect(screen.getByText(en.course.adminOnly)).toBeTruthy()
  })

  test('opens on the course information when no prompt is previewed', () => {
    courseQuery.data = course('STUDENT')
    renderAt('/general/course/cur-1')

    expect(screen.getByRole('region', { name: en.course.courseInfo })).toBeTruthy()
  })

  test('lists the course prompts below the sections, with an add button for teachers', () => {
    courseQuery.data = {
      ...course('FULL'),
      prompts: [
        { id: 'p-2', name: 'Beta' },
        { id: 'p-1', name: 'Alpha' },
      ],
    }
    renderAt('/general/course/cur-1/settings')

    const list = screen.getByRole('list', { name: en.common.prompts })
    expect(Array.from(list.querySelectorAll('[data-testid^="prompt-row-"]')).map((row) => row.getAttribute('data-testid'))).toEqual([
      'prompt-row-Alpha',
      'prompt-row-Beta',
    ])
    expect(screen.getByTestId('create-course-prompt-cur-1-button')).toBeTruthy()
  })

  test('opens a long prompt list collapsed', () => {
    const prompts = Array.from({ length: 8 }, (_, i) => ({ id: `p-${i}`, name: `Prompt ${i}` }))
    courseQuery.data = { ...course('FULL'), prompts }
    renderAt('/general/course/cur-1/settings')

    expect(screen.queryByRole('list', { name: en.common.prompts })).toBeNull()
    expect(screen.getByTestId('course-prompts-toggle').getAttribute('aria-expanded')).toBe('false')
  })

  test('links back to all courses of the chat’s modal', () => {
    courseQuery.data = course('STUDENT')
    renderAt('/other-course/course/cur-1/prompts')

    const back = screen.getByRole('link', { name: en.course.backToCourses })
    expect(back.getAttribute('href')).toBe('/other-course/prompts')
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  test('tells when the course cannot be shown', () => {
    courseQuery.isError = true
    renderAt('/general/course/missing/prompts')

    expect(screen.getByText(en.course.courseViewUnavailable)).toBeTruthy()
    courseQuery.isError = false
  })
})
