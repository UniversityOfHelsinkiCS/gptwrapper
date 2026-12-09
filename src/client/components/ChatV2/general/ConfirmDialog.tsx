import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, type ButtonProps } from '@mui/material'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { focusDialogTitle } from '../../../util/accessibility'

const ConfirmDialog = ({
  open,
  title,
  message,
  onConfirm,
  onCancel,
  confirmText,
  confirmColor = 'error',
}: {
  open: boolean
  title: string
  message: string
  onConfirm: () => void
  onCancel: () => void
  confirmText?: string
  confirmColor?: ButtonProps['color']
}) => {
  const { t } = useTranslation()
  const titleRef = useRef<HTMLHeadingElement>(null)

  return (
    <Dialog open={open} onClose={onCancel} slotProps={{ transition: { onEntered: focusDialogTitle(titleRef) } }}>
      <DialogTitle ref={titleRef} tabIndex={-1} sx={{ outline: 'none' }}>
        {title}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>{message}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} variant="text">
          {t('common:cancel')}
        </Button>
        <Button onClick={onConfirm} variant="contained" color={confirmColor} data-testid="confirm-dialog-confirm">
          {confirmText ?? t('common:delete')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export default ConfirmDialog
