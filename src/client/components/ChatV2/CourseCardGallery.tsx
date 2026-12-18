import { useState } from 'react'
import { Box, FormControlLabel, IconButton, Popover, Switch, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import SchoolIcon from '@mui/icons-material/School'
import FilterListIcon from '@mui/icons-material/FilterList'
import CloseIcon from '@mui/icons-material/Close'
import EventAvailableIcon from '@mui/icons-material/EventAvailable'

import { getLanguageValue } from '@shared/utils'
import type { CoursesViewCourse } from '../../hooks/useUserCourses'
import useCurrentUser from '../../hooks/useCurrentUser'
import useLocalStorageState from '../../hooks/useLocalStorageState'
import { focusIndicatorStyle, selectedTabStyle, switchFocusIndicatorStyle } from '../../util/accessibility'
import OverlayCard from '../common/OverlayCard'
import { StatusAnnouncer } from '../common/accessibility/StatusAnnouncer'
import { canManageCourse, formatDate, getGroupedCourses, isCustomChatInstance } from './util'
import { CourseStatusBadge, courseStatusLabel } from './CourseView/CourseStatus'

/** Id of a course card's button, so that focus can return to the card from the course view */
export const courseCardButtonId = (course: Pick<CoursesViewCourse, 'id'>) => `course-card-button-${course.id}`

export type CourseSortOrder = 'name' | 'period'

const isCourseSortOrder = (value: unknown): value is CourseSortOrder => value === 'name' || value === 'period'

// Courses without an activity period go last
const periodTime = (date?: string) => (date ? new Date(date).getTime() : Number.POSITIVE_INFINITY)

/**
 * Sorts courses alphabetically by name, or by activity period in calendar order: by start date, earliest first, then
 * by end date, with courses of the same period alphabetically.
 */
export const sortCourses = <C extends Pick<CoursesViewCourse, 'name' | 'activityPeriod'>>(courses: C[], order: CourseSortOrder, language: string): C[] => {
  const byName = (a: C, b: C) =>
    getLanguageValue(a.name, language).localeCompare(getLanguageValue(b.name, language), language, { sensitivity: 'base', numeric: true })

  if (order === 'name') return [...courses].sort(byName)

  const earlierFirst = (a?: string, b?: string) => {
    const difference = periodTime(a) - periodTime(b)
    // Both without a date: Infinity - Infinity is NaN
    return Number.isNaN(difference) ? 0 : difference
  }

  return [...courses].sort(
    (a, b) =>
      earlierFirst(a.activityPeriod?.startDate, b.activityPeriod?.startDate) ||
      earlierFirst(a.activityPeriod?.endDate, b.activityPeriod?.endDate) ||
      byName(a, b),
  )
}

const CourseCard = ({ course, onOpen }: { course: CoursesViewCourse; onOpen: (course: CoursesViewCourse) => void }) => {
  const { t, i18n } = useTranslation()
  const name = getLanguageValue(course.name, i18n.language)
  const period = formatDate(course.activityPeriod)
  const promptCount = t('course:promptCount', { count: course.prompts?.length ?? 0 })

  const label = [name, courseStatusLabel(course, t), period, promptCount, t('course:openCourseView')].filter(Boolean).join(', ')

  return (
    <OverlayCard
      component="li"
      id={courseCardButtonId(course)}
      label={label}
      onActivate={() => onOpen(course)}
      testId={`course-card-${course.id}`}
      sx={{ ml: 0.5 }}
    >
      {/* The button's name already has all of this */}
      <Box aria-hidden sx={{ pointerEvents: 'none', display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography variant="subtitle2" component="span" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>
          {name}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 0.5, flexWrap: 'wrap', color: 'text.secondary' }}>
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }} data-testid={`course-card-period-${course.id}`}>
            <EventAvailableIcon fontSize="small" />
            <Typography variant="body2" component="span">
              {period}
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 0.5, flexWrap: 'wrap', mt: 'auto' }}>
          <CourseStatusBadge course={course} t={t} />
          <Typography variant="body2" component="span" color="text.secondary">
            {promptCount}
          </Typography>
        </Box>
      </Box>
    </OverlayCard>
  )
}

/**
 * The cards of one section. The group, named by the section's heading, makes screen readers say which section
 * (course realisations or workspaces) focus moved into; a list's own name is not announced when tabbing into it.
 */
const CardGrid = ({ courses, onOpen, labelledBy }: { courses: CoursesViewCourse[]; onOpen: (course: CoursesViewCourse) => void; labelledBy: string }) => (
  <Box role="group" aria-labelledby={labelledBy} data-testid={`${labelledBy}-group`}>
    <Box
      component="ul"
      aria-labelledby={labelledBy}
      sx={{ listStyle: 'none', m: 0, p: 0, mb: 0.5, display: 'grid', gap: 1.25, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' }}
    >
      {courses.map((course) => (
        <CourseCard key={course.id} course={course} onOpen={onOpen} />
      ))}
    </Box>
  </Box>
)

const SectionLabel = ({ id, children }: { id: string; children: string }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mt: 3, mb: 1.5 }}>
    <Typography
      id={id}
      variant="overline"
      component="h4"
      sx={{ fontWeight: 500, letterSpacing: '0.09em', lineHeight: 1, color: 'text.secondary', whiteSpace: 'nowrap' }}
    >
      {children}
    </Typography>
    <Box sx={{ flex: 1, height: '1px', backgroundColor: 'divider' }} />
  </Box>
)

/** Students can choose the order only when more courses than this are shown */
const SORT_CHOICE_MIN_COURSES = 5

/** The user's courses as cards; opening a card opens the course view. */
const CourseCardGallery = ({ courses, onOpen }: { courses: CoursesViewCourse[]; onOpen: (course: CoursesViewCourse) => void }) => {
  const { t, i18n } = useTranslation()
  const { user } = useCurrentUser()
  const [showInactive, setShowInactive] = useLocalStorageState('promptFilter.showInactive', true)
  const [showEnded, setShowEnded] = useLocalStorageState('promptFilter.showEnded', false)
  const [onlyWithPrompts, setOnlyWithPrompts] = useLocalStorageState('promptFilter.onlyWithPrompts', false)
  const [storedSortOrder, setSortOrder] = useLocalStorageState<CourseSortOrder>('courseCards.sortOrder', 'name')
  const sortOrder: CourseSortOrder = isCourseSortOrder(storedSortOrder) ? storedSortOrder : 'name'
  // Told to screen readers when the user changes the order, not on the first render
  const [sortMessage, setSortMessage] = useState('')
  const [filterAnchor, setFilterAnchor] = useState<HTMLButtonElement | null>(null)

  const handleSortOrderChange = (order: CourseSortOrder | null) => {
    // Pressing the selected button again would unselect it in an exclusive group; keep one order always selected
    if (!order) return
    setSortOrder(order)
    setSortMessage(order === 'name' ? t('accessibility:coursesSortedByName') : t('accessibility:coursesSortedByPeriod'))
  }

  // Staff see inactive and ended courses too, so they can choose whether to show them
  const canFilterByStatus = Boolean(user?.isAdmin || user?.isEmployee)
  const { curreEnabled, curreDisabled, ended } = getGroupedCourses(courses)
  // Only courses with a course id have a chat and a course view
  const statusFiltered = [...curreEnabled, ...(showInactive ? curreDisabled : []), ...(showEnded ? ended : [])].filter((course) => course.courseId)
  const filteredCourses = onlyWithPrompts ? statusFiltered.filter((course) => (course.prompts?.length ?? 0) > 0) : statusFiltered
  // Teachers (staff, or teachers of a course) can always choose; for others a short list is in name order
  const isTeacher = canFilterByStatus || courses.some(canManageCourse)
  const canChooseOrder = isTeacher || filteredCourses.length > SORT_CHOICE_MIN_COURSES
  const visibleCourses = sortCourses(filteredCourses, canChooseOrder ? sortOrder : 'name', i18n.language)
  // All hidden only because they have no prompts: say so, so that the filter is not mistaken for having no courses
  const hiddenForNoPrompts = onlyWithPrompts && visibleCourses.length === 0 && statusFiltered.length > 0

  const sisuCourses = visibleCourses.filter((course) => !isCustomChatInstance(course))
  const customCourses = visibleCourses.filter((course) => isCustomChatInstance(course))

  return (
    <Box sx={{ overflowY: 'auto', pr: 1 }} data-testid="course-card-gallery">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mt: 1 }}>
        <SchoolIcon color="primary" fontSize="large" />
        <Typography variant="h3" fontWeight="bold" sx={{ wordBreak: 'break-word', hyphens: 'auto' }}>
          {t('settings:courses')}
        </Typography>
        <Tooltip title={t('settings:filterCourses')}>
          <IconButton
            onClick={(e) => setFilterAnchor(e.currentTarget)}
            aria-haspopup="dialog"
            aria-expanded={Boolean(filterAnchor)}
            data-testid="course-filter-button"
            sx={{ ml: 'auto', color: filterAnchor ? 'primary.main' : 'text.secondary', ...focusIndicatorStyle() }}
          >
            <FilterListIcon />
          </IconButton>
        </Tooltip>
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 620 }}>
        {t('settings:coursesHelp')}
      </Typography>

      {canChooseOrder && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mt: 2 }}>
          <Typography id="course-sort-label" variant="body2" component="span" color="text.secondary">
            {t('settings:sortCourses')}
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={sortOrder}
            onChange={(_, order: CourseSortOrder | null) => handleSortOrderChange(order)}
            aria-labelledby="course-sort-label"
            data-testid="course-sort"
            sx={{
              ml: 0.7,
              '& .MuiToggleButton-root': { textTransform: 'none', color: 'text.primary', px: 1.5, py: 0.5 },
              // Selection shown by background and weight, as for tabs, not by colour alone
              '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': selectedTabStyle,
            }}
          >
            <ToggleButton value="name" data-testid="course-sort-name">
              {t('settings:sortByName')}
            </ToggleButton>
            <ToggleButton value="period" data-testid="course-sort-period">
              {t('settings:sortByPeriod')}
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>
      )}
      <StatusAnnouncer message={sortMessage} />

      <Popover
        open={Boolean(filterAnchor)}
        anchorEl={filterAnchor}
        onClose={() => setFilterAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-labelledby': 'course-filter-title',
          },
        }}
      >
        <Box sx={{ p: 1, display: 'flex', flexDirection: 'column', minWidth: 260, mb: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography
              id="course-filter-title"
              component="span"
              sx={{ display: 'block', fontSize: '0.725rem', fontWeight: 700, letterSpacing: '0.1em', color: 'text.secondary' }}
            >
              {t('settings:filterCourses')}
            </Typography>
            <IconButton
              size="small"
              onClick={() => setFilterAnchor(null)}
              aria-label={t('common:close')}
              aria-describedby="course-filter-title"
              data-testid="course-filter-close"
              sx={focusIndicatorStyle()}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
          {canFilterByStatus && (
            <>
              <FormControlLabel
                control={<Switch checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} data-testid="filter-show-inactive" />}
                label={t('settings:showInactiveCourses')}
                labelPlacement="start"
                sx={{ justifyContent: 'space-between', ml: 0, mr: 0, ...switchFocusIndicatorStyle }}
              />
              <FormControlLabel
                control={<Switch checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} data-testid="filter-show-ended" />}
                label={t('settings:showEndedCourses')}
                labelPlacement="start"
                sx={{ justifyContent: 'space-between', ml: 0, mr: 0, ...switchFocusIndicatorStyle }}
              />
            </>
          )}
          <FormControlLabel
            control={<Switch checked={onlyWithPrompts} onChange={(e) => setOnlyWithPrompts(e.target.checked)} data-testid="filter-only-with-prompts" />}
            label={t('settings:showOnlyCoursesWithPrompts')}
            labelPlacement="start"
            sx={{ justifyContent: 'space-between', ml: 0, mr: 0, ...switchFocusIndicatorStyle }}
          />
        </Box>
      </Popover>

      {visibleCourses.length === 0 && (
        <Typography color="text.secondary" sx={{ mt: 3 }} data-testid="course-cards-empty">
          {hiddenForNoPrompts ? t('settings:noCoursesWithPrompts') : t('settings:noCourses')}
        </Typography>
      )}

      {sisuCourses.length > 0 && (
        <>
          <SectionLabel id="course-cards-sisu">{t('settings:courseRealisations')}</SectionLabel>
          <CardGrid courses={sisuCourses} onOpen={onOpen} labelledBy="course-cards-sisu" />
        </>
      )}

      {customCourses.length > 0 && (
        <>
          <SectionLabel id="course-cards-workspaces">{t('settings:workspace')}</SectionLabel>
          <CardGrid courses={customCourses} onOpen={onOpen} labelledBy="course-cards-workspaces" />
        </>
      )}
    </Box>
  )
}

export default CourseCardGallery
