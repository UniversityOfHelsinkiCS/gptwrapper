import { Box, Divider, Modal, Typography } from '@mui/material'
import React, { useEffect, useRef } from 'react'
import { TextButton } from './general/Buttons'
import CloseIcon from '@mui/icons-material/Close'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useConfirmDiscardChanges } from '../Prompt/context'
import { requestFocusAfterNavigate } from '../../util/accessibility'

const ModalTitle = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const url = location.pathname

  // The second path segment names the modal: /<courseId>/<modal>/...
  const modal = url.split('/')[2]

  const titleMap: Record<string, string> = {
    prompts: t('sidebar:coursesAndPrompts'),
    course: t('sidebar:coursesAndPrompts'),
    userrags: t('course:userSourceMaterials'),
  }

  return titleMap[modal] ?? t('common:appName')
}

/** `title` overrides the title given by the route (the modals of the chat) */
const TemplateModal: React.FC<{ open: boolean; root: string; title?: string; children: React.ReactNode }> = ({ open, root, title, children }) => {
  const navigate = useNavigate()
  const { t } = useTranslation()

  const confirmDiscardChanges = useConfirmDiscardChanges()

  // Captured synchronously during the initial render, before MUI's own focus trap can move
  // focus into the dialog — this is who opened the modal, and the default place focus should
  // return to when it closes (a more specific action can override this).
  const openerRef = useRef(document.activeElement as HTMLElement | null)

  useEffect(() => {
    const openerId = openerRef.current?.id
    if (openerId) requestFocusAfterNavigate(openerId)
  }, [])

  const handleClose = () => {
    if (!confirmDiscardChanges()) return

    navigate(root)
  }

  return (
    <Modal open={open} onClose={handleClose} disableRestoreFocus>
      <Box
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-modal-title"
        sx={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          display: 'flex',
          flexDirection: 'column',
          width: { xs: '99vw', md: '90vw', lg: '75vw' },
          maxWidth: 1400,
          minHeight: '85vh',
          maxHeight: '85vh',
          bgcolor: 'background.paper',
          boxShadow: 24,
          overflow: 'auto',
          borderRadius: '0.5rem',
          '@media (max-height: 600px)': {
            width: '100vw',
            minHeight: '100dvh',
            maxHeight: '100dvh',
            borderRadius: 0,
          },
        }}
      >
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            p: '1rem',
            position: 'sticky',
            top: 0,
            zIndex: 999,
            bgcolor: 'background.subtle',

            '@media (max-height: 600px)': {
              position: 'static',
            },
          }}
        >
          <Typography variant="h6" component="h2" id="template-modal-title">
            {title ?? <ModalTitle />}
          </Typography>
          <TextButton
            id="close-template-modal"
            aria-label={t('common:close')}
            aria-describedby="template-modal-title"
            data-testid="close-modal"
            onClick={handleClose}
          >
            <CloseIcon />
          </TextButton>
        </Box>
        <Divider />
        <Box sx={{ display: 'flex', p: '0 1rem 1rem 1rem', flex: '1', minHeight: 480, overflow: 'hidden', position: 'relative' }}>{children}</Box>
      </Box>
    </Modal>
  )
}

export default TemplateModal
