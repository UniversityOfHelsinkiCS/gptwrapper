import type React from 'react'
import { Box, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'

import { BlueButton } from '../../ChatV2/general/Buttons'

type AdminSettingRowProps = {
  id: string
  title: string
  description: string
  children: React.ReactNode
}

export const settingTitleId = (id: string) => `${id}-title`
export const settingDescriptionId = (id: string) => `${id}-description`

export const AdminSettingRow = ({ id, title, description, children }: AdminSettingRowProps) => (
  <Box
    sx={{
      display: 'flex',
      flexWrap: { xs: 'wrap', md: 'nowrap' },
      alignItems: 'flex-start',
      gap: 2,
      py: 2.5,
      '&:first-of-type': { pt: 0.5 },
      '&:last-of-type': { pb: 0 },
      '& + &': { borderTop: '1px solid', borderColor: 'divider' },
    }}
  >
    <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
      <Typography id={settingTitleId(id)} variant="subtitle2" component="h6" fontWeight="bold" tabIndex={-1}>
        {title}
      </Typography>
      <Typography id={settingDescriptionId(id)} variant="body2" color="text.secondary">
        {description}
      </Typography>
    </Box>
    <Box sx={{ flex: { xs: '1 1 100%', md: '0 1 380px' }, display: 'flex', flexDirection: 'column', alignItems: { xs: 'stretch', md: 'flex-end' } }}>
      {children}
    </Box>
  </Box>
)

export const SettingSaveButton = ({ blocked, testId }: { blocked: boolean; testId: string }) => {
  const { t } = useTranslation()
  return (
    <BlueButton type="submit" aria-disabled={blocked || undefined} className={blocked ? 'Mui-disabled' : undefined} data-testid={testId}>
      {t('common:save')}
    </BlueButton>
  )
}
