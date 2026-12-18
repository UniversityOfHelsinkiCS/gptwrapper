import Button from '@mui/material/Button'
import { styled } from '@mui/material'
import { Link } from 'react-router-dom'
import { OpenInNew } from '@mui/icons-material'
import type { ElementType, ReactNode } from 'react'

const BaseButton = styled(Button)(({ theme }) => ({
  color: theme.palette.text.primary,
  textTransform: 'none',
  borderRadius: '1.25rem',
  boxShadow: '0 1px 2px lightgray',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '.4rem .8rem',
  whiteSpace: 'nowrap',
  minWidth: 'fit-content',
  '& .MuiButton-startIcon': {
    fontSize: '1.2rem',
  },
  '& .MuiButton-startIcon > *:nth-of-type(1)': {
    fontSize: '1.2rem',
  },
  '& .MuiButton-endIcon': {
    fontSize: '1.2rem',
  },
  '&:has(.MuiButton-startIcon):has(.MuiButton-endIcon)': {
    justifyContent: 'space-between',
  },
  '&.Mui-disabled': {
    backgroundColor: theme.palette.action.disabledBackground,
    color: theme.palette.action.disabled,
    boxShadow: 'none',
  },
}))

export const GrayButton = styled(BaseButton)(({ theme }) => ({
  backgroundColor: theme.palette.action.hover,
  '&:hover': {
    backgroundColor: theme.palette.action.selected,
  },
}))

export const BlueButton = styled(BaseButton)(({ theme }) => ({
  backgroundColor: theme.palette.primary.main,
  color: theme.palette.primary.contrastText,
  '&:hover': {
    backgroundColor: theme.palette.primary.dark,
  },
}))

export const GREEN = { main: '#43A047', dark: '#388E3C' } as const

export const GreenButton = styled(BaseButton)({
  backgroundColor: GREEN.main,
  color: 'white',
  '&:hover': { backgroundColor: GREEN.dark },
})

export const RED = { main: '#d32f2f', dark: '#b71c1c' } as const

export const RedButton = styled(BaseButton)({
  backgroundColor: RED.main,
  color: 'white',
  '&:hover': {
    backgroundColor: RED.dark,
  },
})

export const ORANGE = { main: '#ed6c02', dark: '#e65100' } as const

export const OrangeButton = styled(BaseButton)({
  backgroundColor: ORANGE.main,
  color: 'white',
  '&:hover': {
    backgroundColor: ORANGE.dark,
  },
})

export const OutlineButtonBlack = styled(BaseButton)(({ theme }) => ({
  backgroundColor: 'transparent',
  backdropFilter: 'blur(5px)',
  border: `1px solid ${theme.palette.divider}`,
  '&:hover': {
    backgroundColor: theme.palette.action.hover,
  },
}))

export const OutlineButtonBlue = styled(BaseButton)(({ theme }) => ({
  backgroundColor: 'transparent',
  border: `1px solid ${theme.palette.primary.main}`,
  color: theme.palette.primary.main,
  '&:hover': {
    backgroundColor: theme.palette.primary.light + '14',
  },
  ...theme.applyStyles('dark', {
    borderColor: theme.palette.primary.light,
    color: theme.palette.text.primary,
    '&:hover': {
      backgroundColor: theme.palette.primary.light + '29',
    },
  }),
}))

export const TextButton = styled(BaseButton)(({ theme }) => ({
  backgroundColor: 'transparent',
  boxShadow: 'none',
  border: 'none',
  '&:hover': {
    backgroundColor: theme.palette.action.hover,
  },
  '&.Mui-disabled': {
    backgroundColor: 'transparent',
    color: theme.palette.action.disabled,
    boxShadow: 'none',
  },
}))

type LinkButtonHocProps = {
  button: ElementType
  to: string
  children: ReactNode
  endIcon?: ReactNode
  external?: boolean
}

export const LinkButtonHoc = ({ button: ButtonComponent, to, children, endIcon, external }: LinkButtonHocProps) => (
  <ButtonComponent
    component={external ? 'a' : Link}
    // when external use href, otherwise use to for react-router Link
    to={external ? undefined : to}
    href={external ? to : undefined}
    endIcon={endIcon ?? (external ? <OpenInNew /> : undefined)}
    target={external ? '_blank' : undefined}
    rel={external ? 'noopener noreferrer' : undefined}
  >
    {children}
  </ButtonComponent>
)
