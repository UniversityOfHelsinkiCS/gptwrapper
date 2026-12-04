import { createTheme, darken, lighten, responsiveFontSizes, type Theme, type ThemeOptions } from '@mui/material/styles'
import { useMemo } from 'react'
import { useDarkMode } from './contexts/DarkModeContext'

/**
 * Module augmentation to extend default theme with new colours: https://mui.com/material-ui/customization/palette/#customization
 */
declare module '@mui/material/styles' {
  interface Palette {
    toskaDark: Palette['primary']
    toskaPrimary: Palette['primary']
  }

  interface PaletteOptions {
    toskaDark: PaletteOptions['primary']
    toskaPrimary: PaletteOptions['primary']
  }

  interface TypeBackground {
    subtle: string
    elevated: string
  }
}

export const monospaceFonts = "'Fira Code', 'Cascadia Code', 'Consolas', 'Monaco', 'Courier New', monospace"
export const monospaceStyle = { fontFamily: monospaceFonts, fontSize: 'inherit' } as const

export const SHORT_VIEWPORT = '@media (max-height: 30rem)'

export const focusIndicatorColors = { light: '#005fcc', dark: '#66b2ff' } as const

export const darkSurfaceOutlineColor = '#6b6b6b'

export const focusIndicator = `var(--focus-indicator, ${focusIndicatorColors.light})`
export const focusVisibleOutline = {
  outline: `3px solid ${focusIndicator}`,
  outlineOffset: '2px',
} as const

type TextPaletteKey = 'primary' | 'secondary' | 'error' | 'warning' | 'info' | 'success'

export const accessibleTextColor = (theme: Theme, key: TextPaletteKey): string =>
  theme.palette.mode === 'dark' ? lighten(theme.palette[key].main, 0.5) : darken(theme.palette[key].main, 0.3)

export const darkModeLinkColors = {
  '& a': { color: '#8ab4f8' },
  '& a:visited': { color: '#c58af9' },
} as const

const resetFocusVisibleBackground = {
  '&.Mui-focusVisible': {
    backgroundColor: 'transparent',
  },
} as const

const baseOptions: Omit<ThemeOptions, 'palette'> = {
  typography: {
    fontFamily: ['"Open Sans"', '"Helvetica"', '"Arial"', '"sans-serif"', '"Apple Color Emoji"', '"Segoe UI Emoji"', '"Segoe UI Symbol"'].join(','),
    overline: {
      fontSize: '0.75rem',
    },
  },

  shape: {
    borderRadius: 6,
  },

  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ':focus-visible': focusVisibleOutline,
      },
    },

    MuiButtonBase: {
      defaultProps: {
        disableRipple: true,
      },

      styleOverrides: {
        root: {
          '&:focus-visible': focusVisibleOutline,
        },
      },
    },

    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 3,
        },
        outlined: {
          borderWidth: '2px',
          ':hover': {
            borderWidth: '2px',
          },
        },
        outlinedPrimary: ({ theme }) =>
          theme.applyStyles('dark', {
            color: theme.palette.text.primary,
            borderColor: theme.palette.primary.light,
          }),
      },
    },

    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 5,
        },
        deleteIcon: ({ theme, ownerState }) => ({
          ...((ownerState.color ?? 'default') === 'default' && {
            color: theme.palette.text.secondary,
            '&:hover': {
              color: theme.palette.text.primary,
            },
          }),
          '@media (forced-colors: active)': {
            color: 'ButtonText',
            '&:hover': { color: 'Highlight' },
          },
        }),
      },
    },

    MuiTabs: {
      styleOverrides: {
        indicator: ({ theme }) => theme.applyStyles('dark', { backgroundColor: theme.palette.text.primary }),
      },
    },

    MuiTab: {
      styleOverrides: {
        textColorPrimary: ({ theme }) => theme.applyStyles('dark', { '&.Mui-selected': { color: theme.palette.text.primary } }),
      },
    },

    MuiRadio: {
      styleOverrides: {
        colorPrimary: ({ theme }) => theme.applyStyles('dark', { '&.Mui-checked': { color: accessibleTextColor(theme, 'primary') } }),
      },
    },

    MuiCheckbox: {
      styleOverrides: {
        colorPrimary: ({ theme }) =>
          theme.applyStyles('dark', {
            '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: accessibleTextColor(theme, 'primary') },
          }),
      },
    },

    MuiSwitch: {
      styleOverrides: {
        switchBase: ({ theme }) =>
          theme.applyStyles('light', {
            '&:not(.Mui-checked) .MuiSwitch-thumb': { color: theme.palette.grey[300], border: `1px solid ${theme.palette.grey[500]}` },
            '&:not(.Mui-checked) + .MuiSwitch-track': { opacity: 1, backgroundColor: theme.palette.grey[600] },
          }),
        colorPrimary: ({ theme }) =>
          theme.applyStyles('dark', {
            '&.Mui-checked:not(.Mui-disabled)': { color: lighten(theme.palette.primary.main, 0.75) },
            '&.Mui-checked:not(.Mui-disabled) + .MuiSwitch-track': { opacity: 1, backgroundColor: theme.palette.primary.main },
          }),
      },
    },

    MuiMenuItem: {
      styleOverrides: {
        root: resetFocusVisibleBackground,
      },
    },

    MuiListItemButton: {
      styleOverrides: {
        root: resetFocusVisibleBackground,
      },
    },

    MuiInputBase: {
      styleOverrides: {
        input: ({ theme }) => ({
          '&::placeholder': {
            color: theme.palette.text.secondary,
            opacity: 1,
          },
        }),
      },
    },

    MuiFormLabel: {
      styleOverrides: {
        root: ({ theme }) => ({
          '&.Mui-focused:not(.Mui-error)': {
            color: accessibleTextColor(theme, 'primary'),
          },
          ...theme.applyStyles('dark', {
            '&.Mui-focused:not(.Mui-error)': {
              color: theme.palette.toskaDark.contrastText,
            },
          }),
        }),
      },
    },

    MuiFilledInput: {
      styleOverrides: {
        root: {
          backgroundColor: 'rgba(87, 121, 162, 0.08)',
          ':hover': {
            backgroundColor: 'rgba(87, 121, 162, 0.13)',
          },
          '&.Mui-focused': {
            backgroundColor: 'rgba(87, 121, 162, 0.13)',
          },
        },
      },
    },

    MuiLinearProgress: {
      styleOverrides: {
        root: {
          '@media (forced-colors: active)': {
            border: '1px solid CanvasText',
          },
        },
        bar: {
          '@media (forced-colors: active)': {
            forcedColorAdjust: 'none',
            backgroundColor: 'Highlight',
          },
        },
      },
    },

    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          fontSize: '0.875rem',
          fontWeight: 400,
          lineHeight: 1.43,
          padding: '8px',
        },
      },
    },
  },
}

const useTheme = () => {
  const { darkMode: prefersDarkMode } = useDarkMode()

  const theme = useMemo(
    () =>
      responsiveFontSizes(
        createTheme({
          ...baseOptions,
          palette: {
            mode: prefersDarkMode ? 'dark' : 'light',
            primary: prefersDarkMode ? { main: '#93B4E0', light: '#B7CEEC', dark: '#6A8DBB' } : { main: '#54749C' },
            secondary: prefersDarkMode ? { main: '#AFA6D9', dark: '#8A80B8' } : { main: '#79719D' },
            success: prefersDarkMode ? { main: '#81c784', dark: '#4a7c59' } : { main: '#4a7c59' },
            info: prefersDarkMode ? { main: '#90a9cb', dark: '#5779A2' } : { main: '#5779A2' },
            warning: {
              main: '#aa4308',
            },
            error: prefersDarkMode ? { main: '#e57373', dark: '#9b4545' } : { main: '#9b4545' },
            toskaDark: {
              main: '#1a202c',
              contrastText: '#fff',
            },
            toskaPrimary: {
              main: '#e99939',
              contrastText: '#1a202c',
            },
            background: prefersDarkMode
              ? { default: '#121212', subtle: '#181818', paper: '#1e1e1e', elevated: '#252525' }
              : { default: '#f4f4f4', subtle: 'rgba(87, 121, 162, 0.08)', paper: '#f8f8f8', elevated: '#ffffff' },
          },
        }),
      ),
    [prefersDarkMode],
  )

  return theme
}

export default useTheme
