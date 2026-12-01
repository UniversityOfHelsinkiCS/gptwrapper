import { Box, Divider, Modal, Typography } from '@mui/material'
import React, { useEffect, useRef } from 'react'
import { TextButton } from './general/Buttons'
import CloseIcon from '@mui/icons-material/Close'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { usePromptEditorState } from '../Prompt/context'
import { requestFocusAfterNavigate } from '../../util/accessibility'
import safeLocalStorage from '../../util/safeLocalStorage'

const ModalTitle = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const url = location.pathname

  const titleMap = {
    '/courses': t('sidebar:courseChange'),
    '/course': t('sidebar:courseSettings'),
    '/prompts': t('sidebar:coursesAndPrompts'),
    '/prompt': t('sidebar:promptEdit'),
    '/show': t('sidebar:promptDetails'),
    '/userrags': t('course:userSourceMaterials'),
  }

  const matchedKey = Object.keys(titleMap).find((key) => url.includes(key))
  return matchedKey ? titleMap[matchedKey] : t('common:appName')
}

const TemplateModal: React.FC<{ open: boolean; root: string; children: React.ReactNode }> = ({ open, root, children }) => {
  const navigate = useNavigate()
  const { t } = useTranslation()

  const { hasChanges, setHasChanges, cacheKey, setCacheKey } = usePromptEditorState()

  // Captured synchronously during the initial render, before MUI's own focus trap can move
  // focus into the dialog — this is who opened the modal, and the default place focus should
  // return to when it closes (a more specific action can override this).
  const openerRef = useRef(document.activeElement as HTMLElement | null)

  useEffect(() => {
    const openerId = openerRef.current?.id
    if (openerId) requestFocusAfterNavigate(openerId)
  }, [])

  const handleClose = () => {
    if (hasChanges) {
      const shouldClose = window.confirm(t('prompt:unSavedChanges'))

      if (!shouldClose) return

      setHasChanges(false)
      safeLocalStorage.removeItem(cacheKey)
      setCacheKey('')
    }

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
            <ModalTitle />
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
