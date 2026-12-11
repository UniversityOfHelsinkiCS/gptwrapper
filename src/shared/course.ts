import z from 'zod/v4'

/** Largest course token limit (ChatInstance.usageLimit is a Postgres INTEGER) */
export const MAX_TOKEN_LIMIT = 2_147_483_647

/** Weekly course chat token limit per user, set by admins */
export const TokenLimitSchema = z.number().int().positive().max(MAX_TOKEN_LIMIT)

/** Largest budget bonus in percent, for a course bonus and a user's own boost alike */
export const MAX_BUDGET_BONUS_PERCENT = 300

/** Budget bonus of a course or a user in percent of the base weekly budget, set by admins. null = no bonus */
export const BudgetBonusPercentSchema = z.number().int().nonnegative().max(MAX_BUDGET_BONUS_PERCENT).nullable()
