import { Box, type SxProps, type Theme } from '@mui/material'
import type { ReactNode } from 'react'

/**
 * The page's single `main` landmark, target of the "Skip to content" link. App renders it around routed pages, except
 * for routes with `handle: { providesMain: true }`, which render it themselves (the chat keeps its sidebar outside it).
 */
const PageMain = ({ children, sx }: { children?: ReactNode; sx?: SxProps<Theme> }) => (
  <Box component="main" id="main-content" tabIndex={-1} sx={[{ flex: 1, '&:focus-visible': { outline: 'none' } }, ...(Array.isArray(sx) ? sx : [sx])]}>
    {children}
  </Box>
)

export default PageMain
