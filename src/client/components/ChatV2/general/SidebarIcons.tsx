import { SvgIcon, type SvgIconProps } from '@mui/material'

/**
 * Sidebar toggle icons as inline SVG drawn with currentColor, like the MUI icons. They follow the theme, the button state
 * and Windows High Contrast Mode (forced colours) without extra styles. Pass `titleAccess` to give the icon an accessible
 * name; without it the icon is hidden from assistive technology.
 */
const strokeProps = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

const iconSx = { fontSize: 20 }

export const SidebarOpenIcon = ({ sx, ...props }: SvgIconProps) => (
  <SvgIcon sx={[iconSx, ...(Array.isArray(sx) ? sx : [sx])]} {...props}>
    <g {...strokeProps}>
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
      <path d="M13 8l4 4-4 4" />
    </g>
  </SvgIcon>
)

export const SidebarCloseIcon = ({ sx, ...props }: SvgIconProps) => (
  <SvgIcon sx={[iconSx, ...(Array.isArray(sx) ? sx : [sx])]} {...props}>
    <g {...strokeProps}>
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
      <path d="M17 16l-4-4 4-4" />
    </g>
  </SvgIcon>
)
