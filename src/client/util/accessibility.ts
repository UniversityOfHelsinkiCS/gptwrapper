import type { Theme } from '@mui/material'
import type { SystemStyleObject } from '@mui/system'
import { focusIndicator } from '../theme'

// Pass selector '&:has(:focus-visible)' when focus lands on a child, e.g. a hidden file input inside a label button.
export const focusIndicatorStyle = ({ color, selector = '&.Mui-focusVisible' }: { color?: string; selector?: string } = {}): SystemStyleObject<Theme> => ({
  [selector]: {
    outline: '3px solid',
    outlineColor: color ?? focusIndicator,
    outlineOffset: '-3px',
    backgroundColor: 'transparent',
  },
})

export const optionFocusIndicatorStyle = ({ color }: { color?: string } = {}): SystemStyleObject<Theme> => ({
  display: 'inline-flex',
  maxWidth: 'fit-content',
  alignItems: 'center',
  borderRadius: 1,
  '&:has(:focus-visible)': {
    outline: '3px solid',
    outlineColor: color ?? focusIndicator,
    outlineOffset: '3px',
  },
})

export const switchFocusIndicatorStyle: SystemStyleObject<Theme> = {
  '& .MuiSwitch-switchBase.Mui-focusVisible .MuiSwitch-thumb': {
    outline: '3px solid',
    outlineColor: focusIndicator,
    outlineOffset: '2px',
  },
}

/**
 * MUI focuses the dialog element itself while it is still fading in, so screen readers may announce nothing.
 * Moving the focus to the title (give it `tabIndex={-1}`) once the dialog is shown makes them read the dialog's name.
 * Pass the returned callback as `slotProps.transition.onEntered`.
 */
export const focusDialogTitle = (title: { current: HTMLElement | null }) => (dialog: HTMLElement) => {
  // Only while the focus is still on the dialog element: it may already have moved on, e.g. into a nested dialog.
  const active = document.activeElement
  if (active && dialog.contains(active) && active.getAttribute('role') === 'dialog') title.current?.focus()
}

export const ariaSort = (active: boolean, direction: 'asc' | 'desc') => (active ? (direction === 'asc' ? 'ascending' : 'descending') : undefined)

export const selectedTabStyle: SystemStyleObject<Theme> = {
  backgroundColor: 'action.selected',
  fontWeight: 700,
}

const PENDING_FOCUS_STORAGE_KEY = 'pendingFocusTargetId'

// Some navigations (e.g. a stale-deploy chunk reload, or a route guard swapping the whole
// subtree) can tear down the DOM before an in-memory focus() call would run. Persisting the
// target id survives that and lets the remounted page pick up where the interaction left off.
export const requestFocusAfterNavigate = (elementId: string) => {
  sessionStorage.setItem(PENDING_FOCUS_STORAGE_KEY, elementId)
}

const FOCUS_SETTLE_TIME = 100

const isHiddenFromScreenReaders = (element: HTMLElement) => !!element.closest('[aria-hidden="true"], [inert]')

export const consumePendingFocusTarget = (): boolean => {
  const pendingId = sessionStorage.getItem(PENDING_FOCUS_STORAGE_KEY)
  if (!pendingId) return false

  const target = document.getElementById(pendingId)
  if (!target) return false

  // Behind an open modal (MUI marks the rest of the page aria-hidden): keep the request pending
  // until it closes, otherwise the modal's focus trap swallows it.
  if (isHiddenFromScreenReaders(target)) return false

  sessionStorage.removeItem(PENDING_FOCUS_STORAGE_KEY)
  const focusedBefore = document.activeElement
  setTimeout(() => {
    if (document.activeElement !== focusedBefore && document.activeElement !== document.body) return
    if (target.isConnected && !isHiddenFromScreenReaders(target)) target.focus()
  }, FOCUS_SETTLE_TIME)
  return true
}
