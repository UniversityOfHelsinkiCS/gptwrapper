import type React from 'react'
import { Box, Typography } from '@mui/material'
import { visuallyHidden } from '@mui/utils'

export const CountBadge = ({ count, label }: { count: number; label?: string }) => (
  <>
    <Box
      component="span"
      aria-hidden={label ? true : undefined}
      sx={{ minWidth: 24, px: 0.75, borderRadius: '12px', textAlign: 'center', backgroundColor: 'action.selected', typography: 'body2', fontWeight: 600 }}
    >
      {count}
    </Box>
    {label && (
      <Box component="span" sx={visuallyHidden}>
        {label}
      </Box>
    )}
  </>
)

type CourseCardProps = {
  title: string
  icon?: React.ReactNode
  titleId?: string
  badge?: React.ReactNode
  action?: React.ReactNode
  description?: string
  children?: React.ReactNode
}

export const cardSx = {
  border: '1px solid',
  borderColor: 'divider',
  borderRadius: '12px',
  backgroundColor: 'background.elevated',
  p: { xs: 2, sm: 3 },
  mb: 3,
} as const

/** One part of a course view section in a box of its own: a heading with an icon, and the content. */
const CourseCard = ({ title, icon, titleId, badge, action, description, children }: CourseCardProps) => (
  <Box sx={cardSx}>
    <Box sx={{ mb: children ? 2 : 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
        {icon}
        <Typography id={titleId} variant="subtitle1" component="h5" fontWeight="bold">
          {title}
        </Typography>
        {badge}
        {action && <Box sx={{ ml: 'auto', maxWidth: '100%', minWidth: 0, flexGrow: 1, display: 'flex', justifyContent: 'flex-end' }}>{action}</Box>}
      </Box>
      {description && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, whiteSpace: 'pre-line' }}>
          {description}
        </Typography>
      )}
    </Box>
    {children}
  </Box>
)

export default CourseCard
