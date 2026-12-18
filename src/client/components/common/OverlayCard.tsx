import { Box, Paper } from '@mui/material'
import { alpha, type SxProps, type Theme } from '@mui/material/styles'
import type React from 'react'

type OverlayCardProps = {
  /** Accessible name of the card's button. */
  label: string
  onActivate: (element: HTMLElement) => void
  id?: string
  describedBy?: string
  testId?: string
  component?: React.ElementType
  sx?: SxProps<Theme>
  children: React.ReactNode
}

/**
 * A card that works as one big button: a transparent button covers the whole card, so the card's text stays plain
 * text while the card can be clicked anywhere. The button gets the theme's focus outline, and the card's border is
 * highlighted while it is hovered or focused. Give the content `pointerEvents: 'none'`, and put any other control
 * inside the card above the button with `position: 'relative', zIndex: 1`.
 */
const OverlayCard = ({ label, onActivate, id, describedBy, testId, component = 'div', sx, children }: OverlayCardProps) => (
  <Paper
    component={component}
    variant="outlined"
    sx={[
      {
        position: 'relative',
        p: 2,
        borderRadius: '8px',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'background.elevated',
        transition: 'border-color 120ms ease, background-color 120ms ease',
        '&:hover, &:focus-within': {
          borderColor: 'primary.main',
          backgroundColor: (theme) => alpha(theme.palette.primary.main, 0.04),
        },
      },
      ...(Array.isArray(sx) ? sx : [sx]),
    ]}
  >
    <Box
      component="button"
      type="button"
      id={id}
      aria-label={label}
      aria-describedby={describedBy}
      onClick={(event: React.MouseEvent<HTMLElement>) => onActivate(event.currentTarget)}
      sx={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        m: 0,
        p: 0,
        border: 0,
        borderRadius: 'inherit',
        background: 'none',
        cursor: 'pointer',
        font: 'inherit',
      }}
      data-testid={testId}
    />
    {children}
  </Paper>
)

export default OverlayCard
