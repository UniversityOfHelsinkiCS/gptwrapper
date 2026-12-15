import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Route, Routes } from 'react-router-dom'
import { PromptEditorState } from '../../Prompt/context'
import { PromptStateProvider } from '../PromptState'
import TemplateModal from '../TemplateModal'
import CourseAdminTab from './CourseAdminTab'
import CoursePromptsTab from './CoursePromptsTab'
import CourseSettingsTab from './CourseSettingsTab'
import CourseStudentsTab from './CourseStudentsTab'
import CourseView, { CourseViewIndex } from './CourseView'

/**
 * The routes of a course view, below a route `course/:viewCourseId/*`. `inChat` false: over a page outside the chat,
 * with no list of all courses to go back to.
 */
export const CourseViewRoutes = ({ inChat = true }: { inChat?: boolean }) => (
  <Routes>
    <Route element={<CourseView inChat={inChat} />}>
      <Route index element={<CourseViewIndex />} />
      <Route path="prompts" element={<CoursePromptsTab />} />
      <Route path="settings" element={<CourseSettingsTab />} />
      <Route path="students" element={<CourseStudentsTab />} />
      <Route path="admin" element={<CourseAdminTab />} />
      <Route path="*" element={<Navigate to="prompts" replace />} />
    </Route>
  </Routes>
)

/** Id of a link that opens a course's view over a page, so that focus returns to it when the modal closes */
export const courseViewLinkId = (courseId: string) => `course-view-link-${courseId}`

/**
 * A course view as a modal over a page outside the chat (statistics, course search), at `<root>/course/:viewCourseId`.
 * The page stays under it, and closing the modal goes back to `root`. Choosing a prompt goes to the course's chat.
 */
export const CourseViewModal = ({ root }: { root: string }) => {
  const { t } = useTranslation()
  const [hasChanges, setHasChanges] = useState(false)
  const [cacheKey, setCacheKey] = useState('')

  return (
    <PromptStateProvider>
      <PromptEditorState.Provider value={{ hasChanges, setHasChanges, cacheKey, setCacheKey }}>
        <TemplateModal root={root} open title={t('course:courseView')}>
          <CourseViewRoutes inChat={false} />
        </TemplateModal>
      </PromptEditorState.Provider>
    </PromptStateProvider>
  )
}
