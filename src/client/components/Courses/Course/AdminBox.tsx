import { createContext, useContext } from 'react'
import { Box, Chip, type BoxProps } from '@mui/material'
import { useTranslation } from 'react-i18next'

import { ORANGE } from '../../ChatV2/general/Buttons'

/** False where the view around the boxes already says they are admin-only, e.g. the admin section of a course view */
export const AdminBoxChipContext = createContext(true)

/** The orange "Admin" chip that marks admin-only controls */
export const AdminChip = () => {
  const { t } = useTranslation()
  return <Chip label={t('common:admin')} size="small" sx={{ fontWeight: 600, bgcolor: ORANGE.main, color: 'common.black' }} />
}

/** Frame for admin-only course controls: same orange as OrangeButton to set it apart from the controls teachers see */
export const AdminBox = ({ header, children, ...props }: BoxProps & { header: React.ReactNode }) => {
  const showChip = useContext(AdminBoxChipContext)

  return (
    <Box
      {...props}
      sx={{ border: '1px solid', borderColor: ORANGE.main, borderRadius: '8px', mb: 3, px: 2, py: 1, display: 'flex', flexDirection: 'column', gap: 1 }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {header}
        {showChip && (
          <Box sx={{ ml: 'auto' }}>
            <AdminChip />
          </Box>
        )}
      </Box>
      {children}
    </Box>
  )
}
