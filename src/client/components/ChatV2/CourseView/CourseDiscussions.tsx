import { useState } from 'react'
import { Box, Dialog, DialogContent, DialogTitle, IconButton, Typography, useMediaQuery, useTheme } from '@mui/material'
import { useTranslation } from 'react-i18next'
import ForumIcon from '@mui/icons-material/Forum'
import CloseIcon from '@mui/icons-material/Close'
import type { Course } from '../../../types'
import DiscussionView from '../../Courses/Course/Discussions'
import { OutlineButtonBlue } from '../general/Buttons'
import { sectionSx } from './members'

/** Opens the students' saved discussions of a course that saves them. */
const CourseDiscussions = ({ course }: { course: Course }) => {
  const { t } = useTranslation()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const [open, setOpen] = useState(false)

  if (!course.saveDiscussions) return null

  return (
    <Box sx={sectionSx}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <ForumIcon sx={{ color: 'text.secondary' }} />
        <Typography variant="subtitle1" component="h4" fontWeight="bold">
          {t('course:discussions')}
        </Typography>
      </Box>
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
    </Box>
  )
}

export default CourseDiscussions
