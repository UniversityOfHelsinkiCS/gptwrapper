import { Typography } from '@mui/material'
import type { ReactNode } from 'react'

/** A section heading of the sidebar. */
export const SectionLabel = ({ children, id }: { children: ReactNode; id?: string }) => (
  <Typography
    variant="overline"
    component="h2"
    id={id}
    sx={{
      display: 'block',
      fontSize: '0.75rem',
      fontWeight: 700,
      letterSpacing: '0.1em',
      color: 'text.secondary',
      px: 3,
      pt: 1.5,
      pb: 0.5,
      lineHeight: 1.6,
    }}
  >
    {children}
  </Typography>
)
