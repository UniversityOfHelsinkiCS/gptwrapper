import { Box, Switch, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'

import { getLanguageValue } from '@shared/utils'
import type { Course } from '../../../types'
import { useSaveDiscussionsMutation } from '../../../hooks/useCourseMutation'
import { switchFocusIndicatorStyle } from 'src/client/util/accessibility'
import { AdminSettingRow, settingDescriptionId, settingTitleId } from './AdminSettingRow'

const ID = 'research-course'
const SWITCH_ID = 'research-course-switch'
const ON_LABEL_ID = 'research-course-on'

export const ResearchCourseToggle = ({ course }: { course: Course }) => {
  const { t, i18n } = useTranslation()
  const mutation = useSaveDiscussionsMutation()
  const checked = Boolean(course.saveDiscussions)

  // Focus goes back to the switch after the confirmation dialog, also if it was lost meanwhile, e.g. to the page's body
  const refocusSwitch = () => {
    const active = document.activeElement
    if (!active || active === document.body) document.getElementById(SWITCH_ID)?.focus()
  }

  const handleChange = (next: boolean) => {
    if (mutation.isPending) return
    const confirmed = window.confirm(t(next ? 'course:saveDiscussions' : 'course:unsaveDiscussions', { course: getLanguageValue(course.name, i18n.language) }))
    document.getElementById(SWITCH_ID)?.focus()
    if (!confirmed) return
    mutation.mutate({ chatId: course.courseId as string, saveDiscussions: next }, { onSettled: refocusSwitch })
  }

  return (
    <AdminSettingRow id={ID} title={t('course:reseachCourse')} description={t('course:researchCourseInfo')}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Switch
          id={SWITCH_ID}
          checked={checked}
          onChange={(_, next) => handleChange(next)}
          data-testid="research-course-switch"
          slotProps={{
            input: {
              'aria-labelledby': `${settingTitleId(ID)} ${ON_LABEL_ID}`,
              'aria-describedby': settingDescriptionId(ID),
              'aria-disabled': mutation.isPending || undefined,
            },
          }}
          sx={switchFocusIndicatorStyle}
        />

        <Typography id={ON_LABEL_ID} component="label" htmlFor={SWITCH_ID} variant="body2" fontWeight={600} sx={{ cursor: 'pointer' }}>
          {t('course:switchOn')}
        </Typography>
      </Box>
    </AdminSettingRow>
  )
}
