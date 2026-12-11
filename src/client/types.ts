import type { ChatMessage } from '@shared/chat'
import { Locale } from '@shared/lang'
import { AccessLevel, ChatStatus, Locales, Statistic, Term } from '@shared/types'
import type { PromptTool } from '@shared/promptTools'
import type { UserPreferences } from '@shared/user'
import type { UserStatusResponse } from '@shared/usage'
import type { UsageEnforcement } from '@config'

/*
 * Important: This file contains types used in the client, but we should consider moving them to shared.
 * Before adding new types, consider whether they are already defined in shared or if they should be moved there.
 */

export type SetState<T> = React.Dispatch<React.SetStateAction<T>>

export interface StatisticResponse {
  data: Statistic[]
  terms: Term[]
}

export interface User {
  id: string
  username: string
  language?: keyof Locale
  iamGroups: string[]
  email?: string
  firstNames: string
  lastName: string
  primaryEmail: string
  studentNumber: string
  isAdmin: boolean
  isPowerUser: boolean
  isEmployee: boolean
  usage: number
  budgetBonusPercent?: number | null
  /** The server's `USAGE_ENFORCEMENT`, sent with the logged-in user */
  usageEnforcement?: UsageEnforcement
  isCourseCreator: boolean
  lastRestart: string
  isStatsViewer: boolean
  termsAcceptedAt?: string | null
  preferences?: UserPreferences
  serverVersion?: string
}

export type PromptType = 'CHAT_INSTANCE' | 'PERSONAL' | 'UNIVERSITY' | 'TEMPLATE'

export type PromptLanguage = 'fi' | 'en' | 'sv'

export type Prompt = {
  id: string
  name: string
  userInstructions?: string
  chatInstanceId: string
  systemMessage: string
  messages: ChatMessage[]
  hidden: boolean
  ragHidden: boolean
  published?: boolean | null
  publishAt?: string | null
  type: PromptType
  createdAt: string
  ragIndexId?: number | null
  userId: string | null
  ragIndex?: ragInfo | null
  language?: PromptLanguage | null
  universityPromptId?: string | null
  tools?: PromptTool[]
}

export type ragInfo = {
  metadata: { name: string; language: string }
}

export type PromptInfo = Pick<Prompt, 'name' | 'systemMessage' | 'hidden' | 'type'> & {
  userInstructions: string
}

export type PromptEditorFormState = Pick<Prompt, 'name' | 'systemMessage' | 'hidden' | 'ragHidden' | 'userId'> & {
  userInstructions: string
  ragSystemMessages: string[]
  customMessage: string
  ragIndexId?: number | null
  published?: boolean
  publishAt?: string | null
  /** Optional: the university prompt editor has no tools, and forms cached before tools existed lack them. */
  tools?: PromptTool[]
}

export type PromptEditorFormContextValue = {
  form: PromptEditorFormState
  setForm: React.Dispatch<React.SetStateAction<PromptEditorFormState>>
  /** The tools of the prompt as saved. Shown even when the user cannot add them, so they can keep or remove them. */
  initialTools?: PromptTool[]
  type: PromptType
  ragIndices?: { id: number; metadata: { name: string } }[]
  userRagIndices?: { id: number; metadata: { name: string } }[]
  courseId: string
  nameTaken?: boolean
}

export type PromptEditorContextValue = {
  hasChanges: boolean
  setHasChanges: React.Dispatch<React.SetStateAction<boolean>>
  cacheKey: string
  setCacheKey: React.Dispatch<React.SetStateAction<string>>
}

export interface ChatInstance {
  promptCount?: number
  id: string
  name: Locales
  description: string
  usageLimit: number
  budgetBonusPercent?: number | null
  resetCron?: string
  courseId?: string
  prompts: Prompt[]
  courseUnitRealisationTypeUrn?: string
  activityPeriod: ActivityPeriod
  activated: boolean
  status: ChatStatus
}

export type ActivityPeriod = {
  startDate: string
  endDate: string
}

export interface Enrolment {
  id: string
  user: {
    id: string
    username: string
    last_name: string
    first_names: string
    student_number: string
  }
}

export interface Responsibility {
  id: string
  createdByUserId: string | null
  user: {
    id: string
    username: string
    last_name: string
    first_names: string
  }
}

export interface CourseUnit {
  id: string
  name: Locales
  code: string
}

export interface Course extends ChatInstance {
  activityPeriod: ActivityPeriod
  prompts: Prompt[]
  enrolments: Enrolment[]
  responsibilities: Responsibility[]
  courseUnits: CourseUnit[]
  saveDiscussions: boolean
  accessLevel: AccessLevel
}

export type ChatInstanceUsage = {
  id: string
  usageCount: number
  user: User
  chatInstance: ChatInstance
}

/** `mode` tells whether `usage`/`limit` are weekly tokens or the weekly cost budget (€). */
export type UserStatus = UserStatusResponse

export interface CourseStatistics {
  average: number
  usagePercentage: number
  usages: {
    id: string
    usageCount: number
    userId: string
    chatInstanceId: string
    dataValues: {
      id: string
      userId: string
      usageCount: number
      totalUsageCount: number
    }
  }[]
}

export type ModalInjectedProps = {
  closeModal: () => void
  nextModal: (modalId: string) => void
}

export type ModalEntry<P = any> = {
  name: string
  component: React.ComponentType<P & ModalInjectedProps>
  props?: Record<string, any>
}

export type ModalMap = Record<string, ModalEntry<any>>
