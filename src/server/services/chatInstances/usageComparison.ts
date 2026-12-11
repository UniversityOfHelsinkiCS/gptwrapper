import _ from 'lodash'
import { Op, literal } from 'sequelize'

import { User } from '../../db/models'
import { usageCost, type SortOrder, type UsageComparisonResponse, type UsageComparisonRow, type UsageComparisonSortKey } from '../../../shared/usage'
import { budgetOfCourses, getActiveCourseMembershipsByUser, tokenLimitOfCourses } from './usage'

const percent = (used: number, limit: number) => (limit > 0 ? (used / limit) * 100 : 0)

const median = (values: number[]) => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export type UsageComparisonQuery = {
  orderBy: UsageComparisonSortKey
  order: SortOrder
  limit: number
  offset: number
}

/**
 * One page of the users with usage this week (old tokens or model usage), with the old token % next to the new cost %.
 * The percentages depend on each user's courses, so all rows are computed and sorted here before the page is cut.
 * The memberships of all those users are fetched at once, not per user.
 */
export const getUsageComparison = async ({ orderBy, order, limit, offset }: UsageComparisonQuery): Promise<UsageComparisonResponse> => {
  const users = await User.findAll({
    where: { [Op.or]: [{ usage: { [Op.gt]: 0 } }, literal(`weekly_model_usage <> '{}'::jsonb`)] },
    attributes: ['id', 'username', 'firstNames', 'lastName', 'isPowerUser', 'usage', 'weeklyModelUsage', 'budgetBonusPercent'],
  })

  const coursesByUser = await getActiveCourseMembershipsByUser(users.map((user) => user.id))

  const rows = users.map((user): UsageComparisonRow => {
    const courses = coursesByUser.get(user.id) ?? []
    const tokenUsage = user.usage ?? 0
    const tokenLimit = tokenLimitOfCourses(user, courses)
    const cost = usageCost(user.weeklyModelUsage ?? {})
    const budget = budgetOfCourses(courses, user.budgetBonusPercent ?? null)

    return {
      userId: user.id,
      username: user.username,
      firstNames: user.firstNames ?? null,
      lastName: user.lastName ?? null,
      tokenUsage,
      tokenLimit,
      tokenPercent: percent(tokenUsage, tokenLimit),
      cost,
      budget,
      costPercent: percent(cost, budget.limit),
    }
  })

  const sign = order === 'asc' ? 1 : -1
  rows.sort((a, b) => sign * (a[orderBy] - b[orderBy]))

  return {
    results: rows.slice(offset, offset + limit),
    count: rows.length,
    summary: { totalCost: _.sumBy(rows, 'cost'), medianCostPercent: median(rows.map((row) => row.costPercent)) },
  }
}
