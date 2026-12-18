import { useState } from 'react'
import { Dialog, DialogContent, DialogTitle, IconButton, useMediaQuery, useTheme } from '@mui/material'
import { useTranslation } from 'react-i18next'
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined'
import CloseIcon from '@mui/icons-material/Close'
import type { Course } from '../../../types'
import DiscussionView from '../../Courses/Course/Discussions'
import { OutlineButtonBlue } from '../general/Buttons'
import CourseCard from './CourseCard'

const CourseDiscussions = ({ course }: { course: Course }) => {
  const { t } = useTranslation()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const [open, setOpen] = useState(false)

  if (!course.saveDiscussions) return null

  return (
    <CourseCard
      icon={<ForumOutlinedIcon color="primary" aria-hidden />}
      title={t('course:discussions')}
      description={t('course:researchCourseDiscussionsInfo')}
    >
      <OutlineButtonBlue id="open-course-discussions-button" aria-haspopup="dialog" onClick={() => setOpen(true)} data-testid="open-course-discussions-button">
        {t('course:openDiscussions')}
      </OutlineButtonBlue>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        fullWidth
        maxWidth="lg"
        fullScreen={isMobile}
        aria-labelledby="discussions-modal-title"
        data-testid="course-discussions-dialog"
      >
        <DialogTitle sx={{ pr: 7 }} id="discussions-modal-title">
          {t('course:discussions')}
        </DialogTitle>
        <IconButton
          onClick={() => setOpen(false)}
          aria-label={t('common:close')}
          aria-describedby="discussions-modal-title"
          sx={{ position: 'absolute', right: 8, top: 8 }}
        >
          <CloseIcon />
        </IconButton>
        <DialogContent dividers>
          <DiscussionView courseId={course.courseId ?? undefined} />
        </DialogContent>
      </Dialog>
    </CourseCard>
  )
}

export default CourseDiscussions
