import { type CostUserStatus, usageCost, type UserBudget } from '@shared/usage'
import type { User as UserType } from '@shared/user'
import { User } from '../../db/models'
import { ApplicationError } from '../../util/ApplicationError'
import { nextUsageReset } from '../../util/usageReset'
import { getUserBudget } from './usage'

export type BudgetUsage = { cost: number; budget: UserBudget }

/** The user's weekly cost (stored weekly usage by model at the current config prices) and budget. */
export const getBudgetUsage = async (user: UserType): Promise<BudgetUsage> => {
  const row = await User.findByPk(user.id, { attributes: ['id', 'weeklyModelUsage', 'budgetBonusPercent'] })
  if (!row) throw ApplicationError.NotFound('User not found')
  const budget = await getUserBudget(user, row.budgetBonusPercent ?? null)
  return { cost: usageCost(row.weeklyModelUsage ?? {}), budget }
}

/** At or over 100% of the budget. Admins are not exempted here: callers bypass for them. */
export const isBudgetExhausted = ({ cost, budget }: BudgetUsage): boolean => cost >= budget.limit

/** User status under `USAGE_ENFORCEMENT=cost`: the same in every chat, course or not. */
export const getCostUserStatus = async (user: UserType, now: Date = new Date()): Promise<CostUserStatus> => {
  const { cost, budget } = await getBudgetUsage(user)
  return { mode: 'cost', usage: cost, limit: budget.limit, budget, resetsAt: nextUsageReset(now).toISOString() }
}
