import type { Enrolment, Responsibility, User } from '../../../types'

export const initialsOf = (lastName?: string, firstNames?: string) => {
  const a = firstNames?.trim()?.[0] ?? ''
  const b = lastName?.trim()?.[0] ?? ''
  return `${a}${b}`.toUpperCase()
}

export const fullNameOf = (user: User) => `${user.firstNames ?? ''} ${user.lastName ?? ''}`.trim()

// responsibilities and enrolments carry their user with snake_case name fields
export const memberNameOf = (member: Responsibility | Enrolment) => `${member.user.first_names ?? ''} ${member.user.last_name ?? ''}`.trim()

export const actionButtonSx = {
  padding: '.2rem .6rem',
  fontSize: '0.8125rem',
}

export const addButtonSx = {
  ...actionButtonSx,
  backgroundColor: 'primary.main',
  color: 'primary.contrastText',
  '&:hover': { backgroundColor: 'primary.dark' },
}

/** A bordered box around one section of a course view tab. */
export const sectionSx = { border: '1px solid', borderColor: 'divider', borderRadius: '8px', p: 2, mb: 3 } as const
