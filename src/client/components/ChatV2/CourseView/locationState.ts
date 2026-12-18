import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/** Navigation state of the courses and prompts modal (/:courseId/prompts) */
export type PromptModalLocationState = {
  /** Preview this prompt instead of the active one, e.g. when opened from the source materials view */
  previewPromptId?: string
  /** Open the course cards, e.g. when coming back from a course view */
  showCourses?: boolean
  /** Id of the element to focus once the view has rendered */
  focusId?: string
}

/** Navigation state of a course view (/:courseId/course/:viewCourseId/...) */
export type CourseViewLocationState = {
  /** Preview this prompt of the course */
  previewPromptId?: string
  /** Id of the element to focus once the view has rendered */
  focusId?: string
}

/**
 * Moves focus to the element named by the navigation state's `focusId` once `ready` is true, once per navigation.
 * Moving between views inside the modal unmounts the element that had focus; this puts focus where the user expects
 * it instead of letting it fall to the modal. (`requestFocusAfterNavigate` is not used inside the modal: the modal
 * keeps its own request pending there, for the element that opened it.)
 */
export const useLocationStateFocus = (ready = true) => {
  const location = useLocation()
  const handledKey = useRef<string | null>(null)

  useEffect(() => {
    const focusId = (location.state as { focusId?: string } | null)?.focusId
    if (!ready || !focusId || handledKey.current === location.key) return

    // After this render's elements, and MUI's focus trap, have settled
    const timer = setTimeout(() => {
      const target = document.getElementById(focusId)
      if (!target) return
      handledKey.current = location.key
      target.focus()
    }, 0)
    return () => clearTimeout(timer)
  })
}
