import { Box, FormControlLabel, Paper, Switch, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import useUserCourses from '../../../hooks/useUserCourses'
import { switchFocusIndicatorStyle } from '../../../util/accessibility'
import { StatusAnnouncer } from '../../common/accessibility/StatusAnnouncer'
import { PromptEditorV2 } from '../../Prompt/PromptEditorV2'
import { BlueButton, OutlineButtonBlue } from '../general/Buttons'
import ConfirmDialog from '../general/ConfirmDialog'
import PromptPreview from '../PromptPreview'
import { canManageCourse } from '../util'
import { useCourseView } from './CourseView'

/** The right panel of a course view for its prompts: the prompt picked from the list on the left, or the prompt editor. */
const CoursePromptsTab = () => {
  const { t } = useTranslation()
  const { course, canManage, isAdmin, isMobile, panel, prompts, choosePrompt, backToList } = useCourseView()
  const { courses = [] } = useUserCourses()
  const copyTargets = courses.filter(canManageCourse)
  const { previewPrompt, isEditing } = panel

  // Teachers can preview a course prompt as an enrolled student sees it. Not offered on mobile.
  const canViewAsStudent = !isMobile && Boolean(previewPrompt) && (isAdmin || canManage)

  return (
    <>
      <StatusAnnouncer
        message={isEditing ? t('accessibility:formOpened', { form: previewPrompt ? t('accessibility:editPromptForm') : t('settings:saveNewPrompt') }) : ''}
      />
      {isMobile && (
        <Box sx={{ mt: 1, mb: 1 }}>
          <OutlineButtonBlue onClick={backToList} data-testid="course-view-back-to-menu">
            <ArrowBackIcon />
            {t('course:backToCourseMenu')}
          </OutlineButtonBlue>
        </Box>
      )}
      {isEditing ? (
        <Paper variant="outlined" sx={{ p: 3, borderRadius: '12px' }}>
          <PromptEditorV2 previewPrompt={previewPrompt} onDone={panel.onDone} personal={false} courseId={panel.editCourseId} />
        </Paper>
      ) : (
        <Box role="region" aria-label={t('accessibility:promptPreview')} sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
          {previewPrompt ? (
            <PromptPreview
              prompt={previewPrompt}
              handleEdit={panel.handleEdit}
              handleDelete={panel.handleDelete}
              courses={[course]}
              copyTargets={copyTargets}
              onCopied={() => {}}
              onPublishedChange={panel.handlePublishedChange}
              viewAsStudent={panel.studentView && canViewAsStudent}
            />
          ) : (
            <Box sx={{ display: 'flex', justifyContent: 'center', color: 'text.secondary', mt: 2 }}>
              <Typography>{prompts.length > 0 ? t('settings:noPrompt') : t('settings:noPrompts')}</Typography>
            </Box>
          )}

          {/* Preview action buttons */}
          <Box sx={{ mb: 1, pt: 2, display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'flex-end' }}>
            {canViewAsStudent && (
              <FormControlLabel
                control={<Switch checked={panel.studentView} onChange={(e) => panel.setStudentView(e.target.checked)} data-testid="student-view-toggle" />}
                label={t('prompt:viewAsStudent')}
                sx={{ ml: 0, mr: 'auto', ...switchFocusIndicatorStyle }}
              />
            )}
            {previewPrompt && (
              <BlueButton data-testid="change-to-prompt-button" variant="contained" onClick={() => choosePrompt(previewPrompt)}>
                {t('settings:choosePrompt')}
              </BlueButton>
            )}
          </Box>
        </Box>
      )}

      <ConfirmDialog
        open={!!panel.deleteConfirm}
        title={t('settings:confirmDeletePromptTitle')}
        message={t('settings:confirmDeletePrompt', { name: panel.deleteConfirm?.name })}
        onConfirm={panel.handleDeleteConfirm}
        onCancel={() => panel.setDeleteConfirm(null)}
      />
    </>
  )
}

export default CoursePromptsTab
